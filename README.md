# Electrical and home appliances shop ERP

Billing, stock, purchases, udhaar, accounts, GST, WhatsApp, warranty, CCTV checks and insights for one shop. It runs on the shop computer or on a server of your own.

Try the demo: **https://segysoldier.github.io/electronics/**. It is a sample shop that runs inside your browser. Nothing you type is sent anywhere, and refreshing starts it again. Do not use it for real records.

## Start on Windows

1. Double-click **start-demo.bat** to try a sample shop. Sign in with `owner` and `demo1234`.
2. Double-click **start.bat** for your real shop. The first time, it asks for the shop name and a password for the owner.

3. Use **start-network.bat** instead of start.bat when other computers and phones in the shop should use it too.

Keep the black window open while you work. The app needs [Node.js](https://nodejs.org) 22.13 or newer, and `start.bat` offers to install it. The sample shop and your real shop are kept apart.

## Other computers and phones in the shop

Start the app with **start-network.bat** on the main computer. The window shows an address like `http://192.168.1.5:4000`. Open that on any device on the same Wi-Fi and sign in. If you have not set up your shop yet, the window also shows a setup code to type in.

- If Windows asks, allow Node.js on **private** networks only.
- What is sent over the Wi-Fi is not encrypted here, so keep the Wi-Fi password to staff and do not use it on a guest network. To use the app outside the shop, put it online with HTTPS as described below.

## First day

1. **Settings**: fill in the address, GSTIN and state. The state decides CGST and SGST or IGST.
2. **Products > Import from Excel**: bring in your list with opening stock. Check the GST rates with your CA.
3. **Suppliers** and **Customers**: add them with their old balances.
4. **Settings > Sign-ins**: give each person who uses the computer their own sign-in.
5. **Staff > People**: add everyone who works in the shop, with their salary and commission.

| Role | Can use |
|---|---|
| Owner | everything |
| Store Manager | everything except settings, sign-ins, salaries and the backup download. Marks attendance |
| Sales Executive | bills, customers, udhaar collection, warranty. Never sees purchase prices |
| Inventory Manager | products, stock, purchases, CCTV, insights |
| Accountant | accounts, GST, expenses, purchases, customers, attendance, making and paying salaries |
| Warehouse Staff | receiving goods, counting, CCTV. Never sees purchase prices |

Each person can change their own password from the menu. If the owner forgets theirs, open a command window in this folder and run `node server.js --new-password USERNAME`. It prints a new one.

## Staff

- **Attendance**: press *Everyone is present*, then change the ones who are not. Half days cut half a day's pay and absent days a full day's. Paid leave and days off are not cut. A day nobody marked counts as worked, and the Salary page warns you about it.
- **Salary**: one day's pay is the monthly salary divided by the days in that month. After the month is over, make the salaries, then pay them. You can add a bonus or a cut with a reason, and print a slip.
- **Advances**: give one from the person's page. It is taken off by itself, because the page always shows what is still due.
- **Commission**: a percentage of the person's sales before GST, less goods brought back. A bill counts for the person chosen under *Sold by*, or for whoever's sign-in made it. A manager can change the seller on the bill.
- Once a salary is made, attendance and sellers for that month are fixed. Cancel the salary to correct them.
- Profit & loss counts a salary in the month it was earned. Do not also add it as an expense.
- Only the owner can add people or change a salary. A manager sees staff payments in the cashbook without names.
- The app does not work out PF, ESI, professional tax or TDS. Ask your CA if they apply to you.

## GST

- The app is made for a shop with a regular GST registration. It does not make the bill of supply that the composition scheme needs. Without a GSTIN it warns you on the bill.
- Prices you enter for sale include GST. Purchase prices are before GST.
- A sales return makes a credit note you can print. It reduces the GST for the day of the return.
- **Accounts & GST > GST** has the totals by rate, the HSN summary and the bill register for your CA. It does not file returns, and it does not make e-invoices or e-way bills.
- After filing, set **Settings > Rules > Books closed up to**, so nothing in that period can change.

## Backup and restore

A copy is saved every day in `data/backups` and the last 30 are kept. They are on the same computer, so also use **Settings > Backup & activity > Download backup now** and keep that file somewhere else.

To restore: stop the app, move `data/shop.db`, `data/shop.db-wal` and `data/shop.db-shm` out of the folder, copy the backup into `data`, name it `shop.db` and start again.

## WhatsApp

Without any setup, each message opens in WhatsApp and you press send. To send reminders by themselves you need a WhatsApp Business Platform account from Meta, a phone number for it and approved message templates. Enter them in **Settings > WhatsApp**. Kinds of message without a template name keep opening in WhatsApp. Meta charges for messages. Offers go only to customers who agreed to receive them.

When the app is online you can also connect delivery reports in the same place. Messages then show as delivered, read or failed, and a customer who replies STOP gets no more offers.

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

To get a newer version later, download a backup, then run `git pull && docker compose up -d --build`. Your data stays.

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

The demo website is the same server and screens built to run in a browser tab, from `web/demo`. `npm run build:demo` in `web` writes it to `demo-site`, and the `gh-pages` branch holds what is published.

`AGENTS.md` has the coding rules. `licences` lists other people's work used here.
