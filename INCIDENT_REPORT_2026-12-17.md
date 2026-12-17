# Security Incident Report: `pg-db` Container Compromise & Cryptomining (`2026-12-13` – `2026-12-17`)

**Target Host:** `172.16.18.188` (`dghs-inventory`)  
**Affected Container:** `pg-db` (`postgres:16-alpine`, ID `942744debf06`)  
**Malware Family:** `node-kit` / `lake` dropper + **XMRig 6.27.0** (Monero cryptominer disguised as `node-svc`)  
**Host Compromise Status:** Contained to the `pg-db` container namespace (unprivileged container; no host-level persistence found).

---

## 1. Executive Summary

On **2026-12-13 at 12:24 UTC**, an attacker compromised the `pg-db` PostgreSQL container by exploiting an internet-exposed database port (`0.0.0.0:5432`) protected only by the default password (`password`). Using `postgres` superuser privileges, the attacker executed OS commands inside the container to download and run a multi-stage cryptomining toolkit (`lake` / `node-kit` / `xmrig-6.27.0`), consuming **392% CPU** and **~2.4 GB RAM**.

On **2026-12-17**, forensic artifacts were preserved to `/root/incident-20261217/`, the compromised `pg-db` container was destroyed and recreated from a clean image, all service and OS credentials were rotated, internal service ports (`5432`, `6379`, `9000`, `9001`) were restricted to `127.0.0.1`, and `ufw` was enabled.

---

## 2. How the Attacker Cracked the System (Step-by-Step Attack Chain)

### Step 1: Service Discovery (Exposed PostgreSQL on `0.0.0.0:5432`)
* `docker-compose.yml` published PostgreSQL on `0.0.0.0:5432:5432` and `[::]:5432:5432` with `ufw` inactive on the host.
* `pg_hba.conf` line 128 allowed password authentication from any IP (`host all all all scram-sha-256`).

### Step 2: Credential Brute-Force / Default Password Abuse (`12:24:01 UTC`)
* At `2026-12-13 12:24:01 UTC`, `pg-db` logs recorded a rapid burst of failed login attempts:
  ```text
  FATAL:  password authentication failed for user "postgres"
  DETAIL: Connection matched file "/var/lib/postgresql/data/pg_hba.conf" line 128: "host all all all scram-sha-256"
  ```
* The attacker succeeded shortly after using the default fallback credentials from `docker-compose.yml`:
  * **User:** `postgres`
  * **Password:** `password`

### Step 3: Remote Code Execution via PostgreSQL (`COPY ... FROM PROGRAM`)
* Because `postgres` is a superuser (`rolsuper = t`, `pg_execute_server_program` privileges), the attacker executed shell commands directly from SQL.
* **Evidence:**
  * Autovacuum log at `12:25:44.684 UTC` recorded:
    `dropping orphan temp table "postgres.pg_temp_3._node_agent_exec_00fc9a7bed8ebb87"`
  * Process tree on the host showed `node-agent` spawned directly as a child of the `postgres` server process:
    `containerd-shim (1970)` -> `postgres (2116)` -> `node-agent (2333676)` -> `node-svc (2333806)`

### Step 4: Stage 1 Payload Download & One-Hop Launcher (`lake`)
* At `12:24:27 UTC`, the container downloaded `lake` (`3,668 KB`) from Amazon S3:
  * **URL / Host:** `alphaprod.s3.amazonaws.com` (`3.5.67.66:443`)
* `lake` staged bash launchers and payloads under `/tmp/system/`:
  * `/tmp/system/.pve-alpine-runtime-70/lake-9fe002a6554d7cdf.sh`
  * `/tmp/system/.pve-alpine-runtime-70/server-67fac26c27bfd9a8.sh`
  * `/tmp/system/.pve-alpine-runtime-70/bash`
  * `/tmp/system/.pve-universal-server.XXaikbAM/payload`
* Header comments in `lake-9fe002a6554d7cdf.sh` show it is a **self-propagating one-hop launcher** (`local host scans with server -c; matched hosts run plain server and do not scan again`).
* During installation at `12:24:42–12:24:44 UTC`, Postgres server processes were temporarily killed (`signal 9` / `exit code 137`), triggering automatic WAL recovery.

### Step 5: Stage 2 Cryptominer Deployment (`node-kit` / `xmrig 6.27.0`)
* The installer extracted `node-kit` into `/tmp/system/node-kit-work.XXeFpIFe/node-kit/` and `/var/tmp/.node-svc-70/`.
* **Tools & Binaries Deployed:**
  * `xmrig-6.27.0-linux-x64.tar.gz` / `xmrig` (SHA256: `c579c511ef3e397575466633f4091ba0c5d5a8d387351d9fd63375ffcc16c707`), renamed/invoked as `node-svc`
  * `node-agent` (`/var/tmp/.node-svc-70/.node-kit-6.27.0/node-agent install`) — watchdog/supervisor process
  * `libhide.so`, `ld-svc`, `catalog-sync` — evasion/hiding utilities (`readlink -f /proc/2333806/exe` returned empty)
  * `.tmp-guard`, `.watch.lock`, `.cron-start.lock`, `.mg/run-*/cpu-report.json`
* **Execution Command:**
  ```text
  node-svc -c /var/tmp/.node-svc-70/.timesync --donate-level=0 --print-time=10 --log-file=/var/tmp/.node-svc-70/.node-helper.log --no-color
  ```
* **Mining Configuration (`.timesync`):**
  * **Coin:** `monero`
  * **Pool:** `pool.hashvault.pro:443` (TLS enabled, `tls-fingerprint`: `d0cbbfeff9ecca97e22518dab3fb47eba92b42fb30874725f459a43c5e3deb18`)
  * **Wallet (`user`):** `84KBVvyAgTFcj4XUZYhCQN1HTazR4bHifFmCzczB4ghG1LecGFDYmR5LssfXrEzov9jAzKPvCCxu1SLn8Cqe7EXA6usC2iQ`
  * **Worker Password:** `computer947`

---

## 3. Forensic Investigation & Blast Radius

* **Container Isolation:** `pg-db` ran unprivileged (`Privileged: false`, `CapEff: 0000000000000000`, `Seccomp: 2`).
* **Attacker Source IP:** PostgreSQL was running with `log_line_prefix = '%m [%p] '` and `log_connections = off`, so **the attacker's source IP for the `2026-12-13 12:24 UTC` Postgres breach was not logged**. (The IP `103.247.238.123` seen in `lastb` at `15:00–15:01` was a separate SSH brute-force scan ~2.5 hours after the Postgres compromise.)
* **Other Containers:** `docker diff` on `datacenter-app`, `redis-master`, `redis-replica-1`, `redis-replica-2`, and `minio-server` showed no malicious files.
* **PostgreSQL Integrity:** `pg_roles` contained only standard PostgreSQL system roles plus `postgres`; `pg_extension` contained only `plpgsql`.
* **Host Integrity:** Host `/tmp`, `/var/tmp`, `/dev/shm`, `/etc/cron.d/`, `/etc/cron.hourly/`, `/var/spool/cron/crontabs/`, `systemctl list-timers`, and `/etc/passwd` showed no attacker persistence or rogue accounts.
* **Preserved Forensics on VM (`/root/incident-20261217/`):**
  * `pg-db-diff.txt`
  * `pg-db-inspect.json`
  * `pg-db-logs.txt`
  * `pg-db-malware-artifacts.tar.gz` (`/var/tmp/.node-svc-70` & `/tmp/system`)
  * `datacenter-pre-cleanup.sql` (full `pg_dump` prior to container removal)
  * `docker-compose.yml.bak`

---

## 4. Remediation & Hardening Completed (`2026-12-17`)

1. **Container Wiped & Rebuilt:** Stopped and removed compromised `pg-db` (erasing its writable `overlay2` layer) and recreated it cleanly from `postgres:16-alpine`.
2. **All VM & Service Credentials Rotated:**
   * `postgres` DB password rotated (both in `.env.production` and via `ALTER USER postgres`).
   * `NEXTAUTH_SECRET` rotated in `.env.production` and `.env`.
   * `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` / `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` rotated.
   * `REDIS_PASSWORD` added (`--requirepass` / `--masterauth` across `redis-master`, `redis-replica-1`, `redis-replica-2`, and `REDIS_URL` updated for `app`).
   * OS user `mishealth` password rotated.
3. **Network & Firewall Hardening:**
   * `docker-compose.yml` updated so `db` (`5432`), `redis-master` (`6379`), and `minio` (`9000`, `9001`) bind **only** to `127.0.0.1` instead of `0.0.0.0`.
   * `ufw` enabled on the host allowing only `22/tcp`, `80/tcp`, and `443/tcp`.

---

## 5. Recommended Follow-Up Actions

1. **Rotate External Neon DB Credentials:** `/home/mishealth/datacenter/.env` contains a commented/legacy Neon PostgreSQL connection string (`ep-steep-dream-ad74elsk-pooler.c-2.us-east-1.aws.neon.tech`). If that database is still active, rotate its password in the Neon console.
2. **Enable SSH Key Authentication:** `/home/mishealth/.ssh/authorized_keys` is currently empty. Add your public SSH key and disable `PasswordAuthentication` in `/etc/ssh/sshd_config` (note: `lastb` showed active SSH brute-forcing from `103.247.238.123`).
3. **Update Local Repo:** Apply the same `127.0.0.1` port-binding and `env_file` hardening to your local `docker-compose.yml` so future deployments do not re-expose internal ports.
