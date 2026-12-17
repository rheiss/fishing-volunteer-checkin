#!/usr/bin/env bash
#
# Interactive installer for the Fishing Volunteer Check-in app.
#
#   git clone https://github.com/rheiss/fishing-volunteer-checkin.git
#   cd fishing-volunteer-checkin
#   ./install.sh
#
# Works on Ubuntu/Debian servers (full setup: service, HTTPS, firewall, backups)
# and on macOS/other Linux for local use. Safe to run again: existing settings,
# data and users are kept unless you choose to change them.
#
# Written for bash 3.2+ (the version macOS ships with).

set -euo pipefail

cd "$(dirname "$0")"
APP_DIR="$(pwd)"
APP_NAME="fishing-checkin"
ENV_FILE="$APP_DIR/.env"
DB_FILE="$APP_DIR/data/checkin.db"
MIN_NODE_MAJOR=22
MIN_NODE_MINOR=9

# ---------- output helpers ----------
if [ -t 1 ]; then
  BOLD=$'\033[1m'; DIM=$'\033[2m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; RED=$'\033[31m'; RESET=$'\033[0m'
else
  BOLD=''; DIM=''; GREEN=''; YELLOW=''; RED=''; RESET=''
fi
step()  { printf '\n%s== %s ==%s\n' "$BOLD" "$1" "$RESET"; }
info()  { printf '%s\n' "$1"; }
ok()    { printf '%s✓ %s%s\n' "$GREEN" "$1" "$RESET"; }
warn()  { printf '%s! %s%s\n' "$YELLOW" "$1" "$RESET"; }
fail()  { printf '%s✗ %s%s\n' "$RED" "$1" "$RESET" >&2; exit 1; }

trap 'printf "\n%sInstall stopped (error on line %s). Fix the problem above and run ./install.sh again; it is safe to re-run.%s\n" "$RED" "$LINENO" "$RESET" >&2' ERR

# ask "Question" "default" -> sets REPLY
ask() {
  local prompt="$1" default="${2-}"
  if [ -n "$default" ]; then
    read -r -p "$prompt [$default]: " REPLY || true
    REPLY="${REPLY:-$default}"
  else
    read -r -p "$prompt: " REPLY || true
  fi
}

# ask_yn "Question" "y|n" -> returns 0 for yes
ask_yn() {
  local prompt="$1" default="$2" hint answer
  if [ "$default" = "y" ]; then hint="Y/n"; else hint="y/N"; fi
  while true; do
    read -r -p "$prompt [$hint]: " answer || true
    answer="${answer:-$default}"
    case "$answer" in
      [Yy]|[Yy][Ee][Ss]) return 0 ;;
      [Nn]|[Nn][Oo]) return 1 ;;
      *) info "Please answer y or n." ;;
    esac
  done
}

# Read a secret without echoing -> sets REPLY
ask_secret() {
  read -r -s -p "$1: " REPLY || true
  printf '\n'
}

random_string() { # length
  LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c "$1" || true
}

env_get() { # key -> value from .env (empty if missing)
  [ -f "$ENV_FILE" ] || return 0
  grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true
}

# Number of volunteers whose PIN was hashed with a pepper (0 if no database yet)
db_peppered_count() {
  [ -f "$DB_FILE" ] || { echo 0; return; }
  node -e '
    const s=require("sqlite3"); const db=new s.Database(process.argv[1], s.OPEN_READONLY);
    db.get("SELECT COUNT(*) c FROM volunteers WHERE pin LIKE \x27scryptp$%\x27",(e,r)=>{console.log(e?0:r.c);db.close();});
  ' "$DB_FILE" 2>/dev/null || echo 0
}

# ---------- detect platform ----------
OS="$(uname -s)"
IS_DEBIAN=false
HAS_SYSTEMD=false
if [ "$OS" = "Linux" ] && [ -f /etc/debian_version ]; then IS_DEBIAN=true; fi
if [ "$OS" = "Linux" ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then HAS_SYSTEMD=true; fi

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
  RUN_USER="root"
else
  SUDO="sudo"
  RUN_USER="$(id -un)"
fi

printf '%s\n' "${BOLD}🎣 Fishing Volunteer Check-in: installer${RESET}"
info "This sets up the app in: $APP_DIR"
info "Press Enter to accept the [default] answer to any question."

MODE="local"
if $IS_DEBIAN && $HAS_SYSTEMD; then
  step "Install type"
  info "1) Server: runs all the time, starts on boot, optional HTTPS, firewall and backups"
  info "2) Local:  just set it up so you can run 'npm start' yourself (testing)"
  ask "Choose 1 or 2" "1"
  if [ "$REPLY" = "1" ]; then MODE="server"; fi
else
  info "${DIM}(Not an Ubuntu/Debian server with systemd, so doing a local setup.)${RESET}"
fi

if [ "$MODE" = "server" ] && [ "$RUN_USER" = "root" ]; then
  warn "You're running as root, so the app will run as root."
  info "It's safer to run it as a normal user: create one (e.g. 'adduser checkin'),"
  info "log in as that user, clone the repo, and run ./install.sh there (it will use sudo when needed)."
  ask_yn "Continue as root anyway?" "n" || exit 1
fi

if [ -n "$SUDO" ] && [ "$MODE" = "server" ]; then
  info "Some steps need administrator rights; you may be asked for your password (sudo)."
fi

# ---------- system packages (Debian/Ubuntu) ----------
APT_UPDATED=false
apt_install() {
  if ! $APT_UPDATED; then $SUDO apt-get update -y </dev/null; APT_UPDATED=true; fi
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y "$@" </dev/null
}

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  local v major minor
  v="$(node -p 'process.versions.node' 2>/dev/null)" || return 1
  major="${v%%.*}"; minor="$(printf '%s' "$v" | cut -d. -f2)"
  [ "$major" -gt "$MIN_NODE_MAJOR" ] || { [ "$major" -eq "$MIN_NODE_MAJOR" ] && [ "$minor" -ge "$MIN_NODE_MINOR" ]; }
}

step "Checking requirements"

if $IS_DEBIAN; then
  MISSING=""
  command -v curl >/dev/null 2>&1 || MISSING="$MISSING curl"
  command -v sqlite3 >/dev/null 2>&1 || MISSING="$MISSING sqlite3"
  command -v make >/dev/null 2>&1 || MISSING="$MISSING build-essential"
  command -v openssl >/dev/null 2>&1 || MISSING="$MISSING openssl"
  [ -d /usr/share/zoneinfo/America ] || MISSING="$MISSING tzdata"
  if [ -n "$MISSING" ]; then
    info "Needed system packages:$MISSING"
    if ask_yn "Install them now?" "y"; then
      # shellcheck disable=SC2086
      apt_install $MISSING
    else
      fail "Please install:$MISSING"
    fi
  fi
fi

if node_ok; then
  ok "Node.js $(node -v)"
else
  if command -v node >/dev/null 2>&1; then
    warn "Node.js $(node -v) is too old; version $MIN_NODE_MAJOR.$MIN_NODE_MINOR or newer is needed."
  else
    warn "Node.js is not installed."
  fi
  if $IS_DEBIAN; then
    if ask_yn "Install Node.js 22 now (from NodeSource)?" "y"; then
      if [ -n "$SUDO" ]; then
        curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
      else
        curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
      fi
      apt_install nodejs
      node_ok || fail "Node.js install didn't give a new enough version."
      ok "Node.js $(node -v)"
    else
      fail "Install Node.js 22.9+ and run ./install.sh again."
    fi
  elif [ "$OS" = "Darwin" ]; then
    fail "Install Node.js 22.9+ (e.g. 'brew install node' or https://nodejs.org) and run ./install.sh again."
  else
    fail "Install Node.js 22.9+ (https://nodejs.org) and run ./install.sh again."
  fi
fi

command -v sqlite3 >/dev/null 2>&1 && ok "sqlite3 $(sqlite3 -version | cut -d' ' -f1)" \
  || warn "sqlite3 command not found (only needed for demo data and backups)."

step "Installing app dependencies"
if [ "$MODE" = "server" ]; then
  npm ci --omit=dev --no-audit --no-fund </dev/null
else
  npm ci --no-audit --no-fund </dev/null
fi
ok "Dependencies installed"

# ---------- settings (.env) ----------
step "Settings"

WRITE_ENV=true
GENERATED_PASSWORD=""
if [ -f "$ENV_FILE" ]; then
  info "Found existing settings in .env."
  if ask_yn "Keep the existing settings?" "y"; then WRITE_ENV=false; fi
fi

if $WRITE_ENV; then
  OLD_PEPPER="$(env_get PIN_PEPPER)"

  # Admin password
  info ""
  info "Staff log in to the admin page with their username and one shared admin password."
  if ask_yn "Generate a strong admin password for you?" "y"; then
    ADMIN_PASSWORD="$(random_string 16)"
    GENERATED_PASSWORD="$ADMIN_PASSWORD"
  else
    while true; do
      ask_secret "Admin password (at least 10 characters, no spaces, quotes, # or \\)"
      p1="$REPLY"
      if [ "${#p1}" -lt 10 ]; then info "Too short."; continue; fi
      case "$p1" in
        *[[:space:]]*|*\"*|*\'*|*\#*|*\\*|*\`*) info "Please avoid spaces, quotes, # and backslashes."; continue ;;
      esac
      ask_secret "Type it again"
      if [ "$REPLY" != "$p1" ]; then info "They didn't match."; continue; fi
      ADMIN_PASSWORD="$p1"
      break
    done
  fi

  # PIN pepper
  info ""
  if [ -n "$OLD_PEPPER" ]; then
    info "Keeping your existing PIN_PEPPER (changing it would break every volunteer's PIN)."
    PIN_PEPPER="$OLD_PEPPER"
  elif [ "$(db_peppered_count)" -gt 0 ]; then
    warn "This database already has PINs protected with a PIN_PEPPER from another install."
    while true; do
      ask "Paste that PIN_PEPPER (from the old .env file)" ""
      if printf '%s' "$REPLY" | grep -Eq '^[A-Za-z0-9]{16,}$'; then PIN_PEPPER="$REPLY"; break; fi
      info "That doesn't look right (expected a long string of letters/numbers)."
    done
  else
    PIN_PEPPER="$(openssl rand -hex 32 2>/dev/null || random_string 64)"
    info "Created a secret PIN_PEPPER that protects volunteers' PINs."
  fi

  # Time zone
  info ""
  DETECTED_TZ=""
  if command -v timedatectl >/dev/null 2>&1; then DETECTED_TZ="$(timedatectl show -p Timezone --value 2>/dev/null || true)"; fi
  if [ -z "$DETECTED_TZ" ] && [ -f /etc/timezone ]; then DETECTED_TZ="$(cat /etc/timezone)"; fi
  if [ -z "$DETECTED_TZ" ] && [ -L /etc/localtime ]; then DETECTED_TZ="$(readlink /etc/localtime | sed 's#.*/zoneinfo/##')"; fi
  OLD_TZ="$(env_get TZ)"
  DEFAULT_TZ="${OLD_TZ:-${DETECTED_TZ:-America/New_York}}"
  case "$DEFAULT_TZ" in UTC|Etc/UTC|Etc/Universal) DEFAULT_TZ="America/New_York" ;; esac
  info "Which time zone are your events in? This decides what counts as \"today\"."
  info "${DIM}Examples: America/New_York, America/Chicago, America/Denver, America/Los_Angeles${RESET}"
  while true; do
    ask "Time zone" "$DEFAULT_TZ"
    if [ -f "/usr/share/zoneinfo/$REPLY" ]; then APP_TZ="$REPLY"; break; fi
    info "Unknown time zone \"$REPLY\". Use a name like America/New_York."
  done

  # Port
  ask "Port for the app" "$(env_get PORT | grep -E '^[0-9]+$' || echo 3000)"
  APP_PORT="$REPLY"
  printf '%s' "$APP_PORT" | grep -Eq '^[0-9]+$' || fail "Port must be a number."

  OLD_HOST="$(env_get HOST)"

  umask 077
  {
    echo "# Settings for the Fishing Volunteer Check-in app (written by install.sh)."
    echo "# Keep this file private and BACK IT UP: without PIN_PEPPER, every PIN must be reset."
    echo "ADMIN_PASSWORD=$ADMIN_PASSWORD"
    echo "PIN_PEPPER=$PIN_PEPPER"
    echo "TZ=$APP_TZ"
    echo "PORT=$APP_PORT"
    if [ -n "$OLD_HOST" ]; then echo "HOST=$OLD_HOST"; fi
  } > "$ENV_FILE"
  umask 022
  chmod 600 "$ENV_FILE"
  ok "Saved settings to .env"
else
  APP_PORT="$(env_get PORT)"; APP_PORT="${APP_PORT:-3000}"
  APP_TZ="$(env_get TZ)"
  [ -n "$(env_get ADMIN_PASSWORD)" ] || warn ".env has no ADMIN_PASSWORD, so the admin page will be disabled."
fi

# ---------- database ----------
step "Database"
if [ -f "$DB_FILE" ]; then
  info "Using existing database (your data is kept)."
fi
npm run -s init-db >/dev/null
ok "Database ready at data/checkin.db"

if command -v sqlite3 >/dev/null 2>&1; then
  if ask_yn "Load demo data (36 fake volunteers, sample events, demo staff users) for testing?" "n"; then
    bash dummy-data/setup.sh >/dev/null
    ok "Demo data loaded (admin: admin_sarah; coordinators coord_james/coord_michelle need a password set in the Staff tab)"
  fi
fi

# ---------- staff login ----------
step "Staff login"
USER_COUNT="$(node -e '
  const s=require("sqlite3"); const db=new s.Database(process.argv[1]);
  db.get("SELECT COUNT(*) c FROM users WHERE active=1",(e,r)=>{console.log(e?0:r.c);db.close();});
' "$DB_FILE")"
ADMIN_USERNAME=""
if [ "$USER_COUNT" -eq 0 ]; then
  info "Create your admin username (you'll log in with it plus the admin password)."
  while true; do
    ask "Admin username" "admin"
    if printf '%s' "$REPLY" | grep -Eq '^[A-Za-z0-9_.-]{2,40}$'; then ADMIN_USERNAME="$REPLY"; break; fi
    info "Use 2-40 letters, numbers, dots, dashes or underscores."
  done
  npm run -s add-user -- "$ADMIN_USERNAME" admin
else
  info "$USER_COUNT staff user(s) already exist."
  if ask_yn "Add another staff username?" "n"; then
    ask "Username" ""
    ask_yn "Make them an admin (otherwise coordinator)?" "n" && role=admin || role=coordinator
    npm run -s add-user -- "$REPLY" "$role" || warn "Couldn't add that user."
    if [ "$role" = "coordinator" ]; then warn "Write down the coordinator password shown above."; fi
  fi
fi
info "${DIM}Add more staff any time with: npm run add-user -- <username> [admin|coordinator]${RESET}"

# ---------- server-only steps ----------
DOMAIN=""
SERVICE_DONE=false
if [ "$MODE" = "server" ]; then

  # HTTPS with Caddy
  step "Web address and HTTPS"
  info "To use HTTPS (recommended: PINs and the admin password are sent over the network),"
  info "you need a domain name pointing to this server's IP address, e.g. checkin.yourclub.org."
  PUBLIC_IP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"
  [ -n "$PUBLIC_IP" ] && info "This server's public IP looks like: $PUBLIC_IP"
  ask "Domain name (leave blank to skip HTTPS)" ""
  DOMAIN="$(printf '%s' "$REPLY" | tr 'A-Z' 'a-z' | sed 's#^https\?://##; s#/.*##')"

  if [ -n "$DOMAIN" ]; then
    if command -v getent >/dev/null 2>&1 && [ -n "$PUBLIC_IP" ]; then
      RESOLVED="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1{print $1}' || true)"
      if [ -z "$RESOLVED" ]; then
        warn "$DOMAIN doesn't resolve yet. Create a DNS 'A' record pointing to $PUBLIC_IP."
        info "HTTPS will start working automatically once DNS is set up."
      elif [ "$RESOLVED" != "$PUBLIC_IP" ]; then
        warn "$DOMAIN points to $RESOLVED, not this server ($PUBLIC_IP). Check your DNS 'A' record."
      else
        ok "$DOMAIN points to this server"
      fi
    fi

    if ! command -v caddy >/dev/null 2>&1; then
      info "Installing Caddy (web server that handles HTTPS certificates automatically)..."
      if ! apt_install caddy; then
        apt_install debian-keyring debian-archive-keyring apt-transport-https gnupg
        curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | $SUDO gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
        curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | $SUDO tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
        APT_UPDATED=false
        apt_install caddy
      fi
    fi

    CADDYFILE=/etc/caddy/Caddyfile
    SITE_BLOCK="$DOMAIN {
    reverse_proxy 127.0.0.1:$APP_PORT
}"
    if $SUDO test -f "$CADDYFILE" && $SUDO grep -q "^$DOMAIN {" "$CADDYFILE"; then
      info "Caddy is already set up for $DOMAIN."
    elif ! $SUDO test -f "$CADDYFILE" || $SUDO grep -q '/usr/share/caddy' "$CADDYFILE"; then
      # Stock Caddyfile (welcome page): replace it, keeping a backup
      $SUDO test -f "$CADDYFILE" && $SUDO cp "$CADDYFILE" "$CADDYFILE.bak.$(date +%Y%m%d%H%M%S)"
      printf '%s\n' "$SITE_BLOCK" | $SUDO tee "$CADDYFILE" >/dev/null
    else
      $SUDO cp "$CADDYFILE" "$CADDYFILE.bak.$(date +%Y%m%d%H%M%S)"
      printf '\n%s\n' "$SITE_BLOCK" | $SUDO tee -a "$CADDYFILE" >/dev/null
    fi
    $SUDO caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1 || fail "Caddy config check failed; see $CADDYFILE"
    $SUDO systemctl enable --now caddy >/dev/null 2>&1
    $SUDO systemctl reload caddy
    ok "Caddy serves https://$DOMAIN -> app on port $APP_PORT"

    # App only needs to listen locally now
    if grep -q '^HOST=' "$ENV_FILE"; then
      sed -i 's/^HOST=.*/HOST=127.0.0.1/' "$ENV_FILE"
    else
      echo "HOST=127.0.0.1" >> "$ENV_FILE"
    fi
  else
    warn "Skipping HTTPS. The app will be reachable at http://<server-ip>:$APP_PORT (not encrypted)."
    sed -i '/^HOST=/d' "$ENV_FILE"
  fi

  # systemd service
  step "Run on startup"
  if ask_yn "Run the app as a service (starts on boot, restarts if it crashes)?" "y"; then
    NODE_BIN="$(command -v node)"
    $SUDO tee "/etc/systemd/system/$APP_NAME.service" >/dev/null <<UNIT
[Unit]
Description=Fishing Volunteer Check-in
After=network.target

[Service]
Type=simple
User=$RUN_USER
WorkingDirectory=$APP_DIR
ExecStart=$NODE_BIN --env-file-if-exists=$ENV_FILE $APP_DIR/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
    $SUDO systemctl daemon-reload
    $SUDO systemctl enable "$APP_NAME" >/dev/null 2>&1
    $SUDO systemctl restart "$APP_NAME"
    sleep 3
    if $SUDO systemctl is-active --quiet "$APP_NAME"; then
      ok "Service '$APP_NAME' is running"
      SERVICE_DONE=true
    else
      warn "The service didn't start. Recent log:"
      $SUDO journalctl -u "$APP_NAME" -n 20 --no-pager || true
    fi
  fi

  # Firewall
  step "Firewall"
  if command -v ufw >/dev/null 2>&1; then
    if [ -n "$DOMAIN" ]; then
      PORTS_DESC="SSH, HTTP (80) and HTTPS (443)"
    else
      PORTS_DESC="SSH and the app port ($APP_PORT)"
    fi
    # Use the SSH port sshd actually listens on, so we never lock you out
    SSH_PORT="$($SUDO sshd -T 2>/dev/null | awk '$1=="port"{print $2; exit}' || true)"
    SSH_PORT="${SSH_PORT:-22}"
    PORTS_DESC="${PORTS_DESC/SSH/SSH (port $SSH_PORT)}"
    if ask_yn "Turn on the firewall, allowing only $PORTS_DESC?" "y"; then
      $SUDO ufw allow "$SSH_PORT/tcp" >/dev/null
      if [ -n "$DOMAIN" ]; then
        $SUDO ufw allow 80/tcp >/dev/null
        $SUDO ufw allow 443/tcp >/dev/null
      else
        $SUDO ufw allow "$APP_PORT/tcp" >/dev/null
      fi
      $SUDO ufw --force enable >/dev/null
      ok "Firewall on"
    fi
  else
    info "ufw isn't installed; skipping. (Your cloud provider's firewall may cover this.)"
  fi

  # Backups
  step "Backups"
  if command -v sqlite3 >/dev/null 2>&1 && command -v crontab >/dev/null 2>&1; then
    BACKUP_DIR="$HOME/checkin-backups"
    if crontab -l 2>/dev/null | grep -q "# $APP_NAME-backup"; then
      info "Nightly backup already scheduled."
    elif ask_yn "Back up the database every night at 2am to $BACKUP_DIR (keeps 30 days)?" "y"; then
      mkdir -p "$BACKUP_DIR"
      chmod 700 "$BACKUP_DIR"
      CRON_LINE="0 2 * * * sqlite3 '$DB_FILE' \".backup '$BACKUP_DIR/checkin-\$(date +\\%F).db'\" && find '$BACKUP_DIR' -name 'checkin-*.db' -mtime +30 -delete # $APP_NAME-backup"
      ( crontab -l 2>/dev/null || true; echo "$CRON_LINE" ) | crontab -
      ok "Nightly backup scheduled"
    fi
    info "Also keep a copy of .env somewhere safe (e.g. a password manager): backups need its PIN_PEPPER."
  else
    info "sqlite3/cron not available; skipping automatic backups."
  fi
fi

# ---------- summary ----------
step "All done 🎣"
if [ "$MODE" = "server" ]; then
  if [ -n "$DOMAIN" ]; then
    BASE_URL="https://$DOMAIN"
  else
    BASE_URL="http://${PUBLIC_IP:-<server-ip>}:$APP_PORT"
  fi
  info "Check-in page (put this in the QR code): $BASE_URL"
  info "Admin dashboard:                         $BASE_URL/admin.html"
  if $SERVICE_DONE; then
    info ""
    info "Manage the app:"
    info "  sudo systemctl status $APP_NAME     # is it running?"
    info "  sudo systemctl restart $APP_NAME    # restart (e.g. after changing .env)"
    info "  sudo journalctl -u $APP_NAME -f     # view logs"
  else
    info "Start it with: npm start"
  fi
else
  info "Start the app with:  npm start"
  info "Check-in page:       http://localhost:$APP_PORT"
  info "Admin dashboard:     http://localhost:$APP_PORT/admin.html"
fi
info ""
if [ -n "$ADMIN_USERNAME" ]; then info "Admin username:  $ADMIN_USERNAME"; fi
if [ -n "$GENERATED_PASSWORD" ]; then
  info "Admin password:  $GENERATED_PASSWORD"
  warn "Write this password down now; it's also saved in .env."
fi
info "Time zone:       ${APP_TZ:-not set}"
info ""
info "To update later:  git pull && ./install.sh   (keeps your settings and data)"
