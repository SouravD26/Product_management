# Product_management

## Amita Essentials Ecommerce Product Manager

A React, Node.js, Express, and MongoDB application for managing ecommerce inventory, marketplace sales, returns, and monthly profit.

## Run locally

1. Install Node.js and start MongoDB, or prepare a MongoDB connection string.
2. Copy `.env.example` to `.env`; update `MONGODB_URI` if you are not using the default local MongoDB instance.
3. Install dependencies with `npm install`.
4. Start the frontend and API with `npm run dev` (on Windows PowerShell, use `npm.cmd run dev`).
5. Open the Vite URL printed in the terminal, normally `http://localhost:5173`.

For a production build, run `npm run build`, then `npm start`. The Node server serves the built app and API on port `5000` by default.

Keep secrets in `.env`. It is excluded from Git; `.env.example` contains placeholders only.

## Deploy to Vercel

The repository includes a Vercel serverless API entry point and builds the React app to `dist`. Before deploying, use a hosted MongoDB database such as MongoDB Atlas; Vercel cannot reach a MongoDB instance running only on your computer. In the Vercel project, add `MONGODB_URI` with the Atlas connection string and optionally `OPENAI_API_KEY` and `OPENAI_MODEL` under **Settings → Environment Variables**, then redeploy. Make sure the Atlas network access rules allow Vercel connections. Never commit `.env` or paste secrets into source files.

## Features

- **Inventory:** manage product images, names, SKUs, HSN codes, categories, stock in individual units, pack sizes from one to four, prices and costs per pack, desired profit, commission, GST, delivery, packaging, other spend, and return assumptions. Product images are resized in the browser and stored in MongoDB.
- **Product labels:** print QR + barcode labels from the Inventory list (Label button on each product). Each label shows the shop name, product, MRP incl. of all taxes, optional batch and packed date, a QR code with the product details and a Code 128 barcode of the SKU. Sizes: 75 × 50 mm roll, 50 × 25 mm roll, or an A4 sheet of 21.
- **Pricing:** calculate a suggested selling price from desired profit, GST-inclusive selling price assumptions, commission, delivery, packaging, additional spend, and expected returns.
- **Sales and returns:** record each sale with its marketplace (Flipkart, Amazon, Meesho, or Other) and sale date. Stock is reduced by the number of individual units in each pack. Processing a return updates the original sale and restores those units.
- **Sales calendar:** view products sold by date and marketplace; select a day to see its orders and quantities.
- **Sales editing and deletion:** update a sale's date, marketplace, products, or quantities. Delete a sale or a report line; unreturned units are restored to inventory.
- **Monthly reports:** review revenue, product costs, fees, desired profit, and actual net profit for the selected month. Returns are reported in the original sale month. Product edits do not rewrite historical sales. Export the detail table to CSV.
- **Dashboard assistant:** ask about sales, profit, returns, fees, stock, prices, invoices, customers and refills for any period, marketplace, product or customer ("Meesho profit last month", "top 5 products this year", "is my price right for SKU123?"), or how to use the app. Figures are calculated on the server from MongoDB with the same formulas as Profit reports. With `OPENAI_API_KEY` set (and optionally `OPENAI_MODEL`), the AI answers open-ended questions by calling those calculation tools; only the results it asks for are sent to OpenAI (no product images). Without a key, or if the AI service fails, a built-in answerer uses the same calculations. API usage may incur charges.

## Profit calculations

The price suggestion works backward from desired profit per kept sale. It treats the entered selling price as GST-inclusive, applies commission after GST, and accounts for delivery, packaging, additional spend, expected returns, and return shipping. Good and damaged return rates split expected returns. Monthly actual profit is calculated from recorded sale and return quantities, saved product costs, GST, commission, and fees. Currency is INR.

## API

- `GET /api/health`
- `GET /api/products`, `POST /api/products`, `PUT /api/products/:id`, `DELETE /api/products/:id`
- `GET /api/sales`, `POST /api/sales`, `PATCH /api/sales/:saleId`, `DELETE /api/sales/:saleId`
- `POST /api/sales/:saleId/returns`
- `DELETE /api/sales/:saleId/items/:itemIndex`
- `GET /api/reports/monthly?month=YYYY-MM`
- `POST /api/chat`
