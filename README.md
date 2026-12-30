# Electrical and home appliances shop ERP

Billing, stock, purchases, udhaar, accounts, GST, WhatsApp, warranty, CCTV checks and insights for one shop. It runs on the shop computer or on a server of your own.

## Start on Windows

1. Double-click **start-demo.bat** to try a sample shop. Sign in with `owner` and `demo1234`.
2. Double-click **start.bat** for your real shop. The first time, it asks for the shop name and a password for the owner.

Keep the black window open while you work. The app needs [Node.js](https://nodejs.org) 22.13 or newer, and `start.bat` offers to install it. The sample shop and your real shop are kept apart.

## First day

1. **Settings**: fill in the address, GSTIN and state. The state decides CGST and SGST or IGST.
2. **Products > Import from Excel**: bring in your list with opening stock. Check the GST rates with your CA.
3. **Suppliers** and **Customers**: add them with their old balances.
4. **Settings > Staff**: give each person their own sign-in.

| Role | Can use |
|---|---|
| Owner | everything |
| Store Manager | everything except settings, staff and the backup download |
| Sales Executive | bills, customers, udhaar collection, warranty. Never sees purchase prices |
| Inventory Manager | products, stock, purchases, CCTV, insights |
| Accountant | accounts, GST, expenses, purchases, customers |
| Warehouse Staff | receiving goods, counting, CCTV. Never sees purchase prices |

## Backup and restore

A copy is saved every day in `data/backups` and the last 30 are kept. They are on the same computer, so also use **Settings > Backup & activity > Download backup now** and keep that file somewhere else.

To restore: stop the app, move `data/shop.db`, `data/shop.db-wal` and `data/shop.db-shm` out of the folder, copy the backup into `data`, name it `shop.db` and start again.

## WhatsApp

Without any setup, each message opens in WhatsApp and you press send. To send reminders by themselves you need a WhatsApp Business Platform account from Meta, a phone number for it and approved message templates. Enter them in **Settings > WhatsApp**. Meta charges for messages. Offers go only to customers who agreed to receive them.

## CCTV

The app compares goods seen moving with bills and purchases made around the same time, and raises an alert when nothing matches. Movements reach it in three ways:

- **Watch** screen: notices motion on a shop camera with a picture address, or on a webcam. It does not recognise products, and works while the page is open.
- **Recorder link**: detection software on your CCTV can send product and quantity to the app.
- Typed in by staff.

## Put it online

You need a small Linux server with Docker and a domain name pointing to it.

```
git clone https://github.com/segysoldier/electronics && cd electronics
echo "DOMAIN=shop.example.com" > .env
docker compose up -d --build
docker compose logs app
```

The log shows a setup code. Open your domain, enter the code and create the owner. HTTPS is set up automatically. The data is in the Docker volume `data`; download a backup often.

Vercel, Netlify and GitHub Pages will not work, because the app needs a disk that keeps its files. Run one copy only.

| Setting | Default | Meaning |
|---|---|---|
| `HOST` | `127.0.0.1` | `0.0.0.0` lets other computers connect |
| `PORT` | `4000` | |
| `DATA_DIR` | `./data` | where the shop's data is kept |
| `SETUP_CODE` | made at start | needed for the first setup when `HOST` is not this computer |
| `HTTPS_PROXY_MODE` | off | `1` when an HTTPS proxy is in front |

## Change the code

The server is plain Node.js with no packages to install. The screens are React and Astryx in `web`, built into `public`.

```
npm test
npm run demo
cd web && npm ci && npm run build
```

`AGENTS.md` has the coding rules. `licences` lists other people's work used here.
