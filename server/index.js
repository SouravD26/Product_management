import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Product from './models/Product.js';
import Sale from './models/Sale.js';
import Settings from './models/Settings.js';
import Invoice from './models/Invoice.js';
import Counter from './models/Counter.js';
import Customer from './models/Customer.js';
import Refill from './models/Refill.js';
import { addRow, emptyTotals, round, saleItemRow } from './metrics.js';
import { answerChat } from './assistant.js';

const app = express();
const rootDir = path.dirname(fileURLToPath(import.meta.url));
app.use(cors());
app.use(express.json({ limit: '3mb' }));

let mongoConnectionPromise;
const connectDatabase = async () => {
  if (mongoose.connection.readyState === 1) return;
  const mongoUri = process.env.MONGODB_URI || (process.env.VERCEL ? '' : 'mongodb://127.0.0.1:27017/meridian');
  if (!mongoUri) throw new Error('MONGODB_URI is not configured. Add a MongoDB Atlas connection string in the Vercel project environment variables.');
  if (!mongoConnectionPromise) {
    // Every Vercel function instance opens its own pool, and the free M0 cluster
    // allows only 500 connections in total. Keep each pool small and let idle
    // sockets close so frozen/abandoned instances don't hold connections open.
    mongoConnectionPromise = mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: process.env.VERCEL ? 3 : 10,
      minPoolSize: 0,
      maxIdleTimeMS: 10000,
    })
      .catch((error) => { mongoConnectionPromise = undefined; throw error; });
  }
  await mongoConnectionPromise;
};
// Start connecting at startup so the first request doesn't pay for the handshake.
connectDatabase().catch(() => {});

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const validProductImage = (image) => image === undefined || image === '' || (
  typeof image === 'string' && image.length <= 2_000_000 &&
  /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image)
);
const stockGroupIdFor = (product) => String(product.stockGroupId || product._id);
const stockGroupFilter = (stockGroupId) => ({ $or: [{ _id: stockGroupId }, { stockGroupId }] });
const setStockGroupQuantity = async (stockGroupId, quantity) => {
  await Product.updateMany(stockGroupFilter(stockGroupId), { $set: { quantity } });
};

// In Vercel's serverless runtime, connect on demand and reuse the connection
// for warm function instances. Locally this also waits for MongoDB per request.
app.use('/api', asyncRoute(async (_req, _res, next) => {
  await connectDatabase();
  next();
}));

app.get('/api/health', (_req, res) => res.json({
  status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  assistant: process.env.OPENAI_API_KEY ? 'ai' : 'local',
}));

app.post('/api/chat', asyncRoute(async (req, res) => {
  const question = typeof req.body.question === 'string' ? req.body.question.trim().slice(0, 2000) : '';
  if (!question) return res.status(400).json({ message: 'Enter a question.' });
  const history = Array.isArray(req.body.history) ? req.body.history.slice(-10).flatMap((entry) => {
    if (!['user', 'assistant'].includes(entry?.role) || typeof entry?.text !== 'string') return [];
    return [{ role: entry.role, content: entry.text.slice(0, 2000) }];
  }) : [];
  const month = /^\d{4}-\d{2}$/.test(req.body.month || '') ? req.body.month : null;
  res.json(await answerChat({ question, history, month }));
}));

app.get('/api/products', asyncRoute(async (_req, res) => {
  const products = await Product.find().sort({ updatedAt: -1 }).lean();
  res.json(products);
}));

app.get('/api/refills', asyncRoute(async (_req, res) => {
  const refills = await Refill.find().sort({ refillDate: -1, createdAt: -1 }).lean();
  res.json(refills);
}));

app.post('/api/products/:id/refills', asyncRoute(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) return res.status(404).json({ message: 'Product not found.' });
  const quantity = Number(req.body.quantity);
  const pricePerPack = Number(req.body.pricePerPack);
  const refillDate = new Date(`${req.body.refillDate}T00:00:00.000Z`);
  if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Refill quantity must be a whole number greater than zero.' });
  if (!Number.isFinite(pricePerPack) || pricePerPack < 0) return res.status(400).json({ message: 'Refill price must be zero or greater.' });
  if (!req.body.refillDate || Number.isNaN(refillDate.getTime()) || refillDate.toISOString().slice(0, 10) !== req.body.refillDate) {
    return res.status(400).json({ message: 'Choose a valid refill date.' });
  }
  const stockGroupId = stockGroupIdFor(product);
  const stockOwner = await Product.findById(stockGroupId) || product;
  await setStockGroupQuantity(stockGroupId, Number(stockOwner.quantity || 0) + quantity);
  const refill = await Refill.create({
    product: product._id,
    stockGroupId,
    name: product.name,
    sku: product.sku,
    quantity,
    refillDate,
    pricePerPack,
    packSize: Number(product.packSize || 1),
  });
  res.status(201).json(refill);
}));

app.post('/api/products', asyncRoute(async (req, res) => {
  if (!validProductImage(req.body.image)) return res.status(400).json({ message: 'Product image must be a PNG, JPEG, or WebP image under 2 MB after resizing.' });
  const productId = new mongoose.Types.ObjectId();
  let stockGroupId = String(productId);
  let quantity = Number(req.body.quantity);
  if (req.body.stockGroupId) {
    const stockSource = await Product.findById(req.body.stockGroupId);
    if (!stockSource) return res.status(404).json({ message: 'The selected shared stock item was not found.' });
    stockGroupId = stockGroupIdFor(stockSource);
    const stockOwner = await Product.findById(stockGroupId);
    quantity = Number(stockOwner?.quantity ?? stockSource.quantity);
  }
  const product = await Product.create({ ...req.body, _id: productId, stockGroupId, quantity });
  res.status(201).json(product);
}));

app.put('/api/products/:id', asyncRoute(async (req, res) => {
  if (!validProductImage(req.body.image)) return res.status(400).json({ message: 'Product image must be a PNG, JPEG, or WebP image under 2 MB after resizing.' });
  const existing = await Product.findById(req.params.id);
  if (!existing) return res.status(404).json({ message: 'Product not found.' });
  const currentGroupId = stockGroupIdFor(existing);
  let nextGroupId = String(existing._id);
  if (req.body.stockGroupId) {
    const stockSource = await Product.findById(req.body.stockGroupId);
    if (!stockSource) return res.status(404).json({ message: 'The selected shared stock item was not found.' });
    nextGroupId = stockGroupIdFor(stockSource);
  }
  if (currentGroupId === String(existing._id) && nextGroupId !== currentGroupId) {
    const sharedListings = await Product.countDocuments({ stockGroupId: currentGroupId, _id: { $ne: existing._id } });
    if (sharedListings) return res.status(409).json({ message: 'This listing owns shared stock. Edit another listing to change its stock sharing.' });
  }
  const stockOwner = nextGroupId === currentGroupId
    ? existing
    : await Product.findById(nextGroupId);
  if (!stockOwner) return res.status(404).json({ message: 'The selected shared stock item was not found.' });
  const quantity = nextGroupId === currentGroupId ? Number(req.body.quantity) : Number(stockOwner.quantity);
  const update = { ...req.body, stockGroupId: nextGroupId, quantity };
  delete update._id;
  delete update.__v;
  delete update.createdAt;
  const product = await Product.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
  if (!product) return res.status(404).json({ message: 'Product not found.' });
  await setStockGroupQuantity(nextGroupId, quantity);
  res.json(product);
}));

app.delete('/api/products/:id', asyncRoute(async (req, res) => {
  const hasSales = await Sale.exists({ 'items.product': req.params.id });
  if (hasSales) return res.status(409).json({ message: 'This product has sales history and cannot be deleted. Set its stock to zero instead.' });
  const product = await Product.findById(req.params.id);
  if (!product) return res.status(404).json({ message: 'Product not found.' });
  const groupId = stockGroupIdFor(product);
  if (groupId === String(product._id)) {
    const replacement = await Product.findOne({ stockGroupId: groupId, _id: { $ne: product._id } }).sort({ createdAt: 1 });
    if (replacement) await Product.updateMany(stockGroupFilter(groupId), { $set: { stockGroupId: replacement._id, quantity: product.quantity } });
  }
  await Product.findByIdAndDelete(req.params.id);
  res.json({ message: 'Product deleted.' });
}));

app.get('/api/sales', asyncRoute(async (_req, res) => {
  const sales = await Sale.find().sort({ createdAt: -1 }).lean();
  res.json(sales);
}));

app.post('/api/sales', asyncRoute(async (req, res) => {
  if (!Array.isArray(req.body.items) || req.body.items.length === 0) return res.status(400).json({ message: 'Add at least one item to the sale.' });
  const platforms = ['Flipkart', 'Amazon', 'Meesho', 'Other'];
  const platform = platforms.includes(req.body.platform) ? req.body.platform : '';
  if (!platform) return res.status(400).json({ message: 'Choose a marketplace for this sale.' });
  const saleDateText = typeof req.body.saleDate === 'string' ? req.body.saleDate : new Date().toISOString().slice(0, 10);
  const saleDate = /^\d{4}-\d{2}-\d{2}$/.test(saleDateText) ? new Date(`${saleDateText}T00:00:00.000Z`) : null;
  if (!saleDate || Number.isNaN(saleDate.getTime()) || saleDate.toISOString().slice(0, 10) !== saleDateText) return res.status(400).json({ message: 'Choose a valid sale date.' });
  const items = [];
  const quantitiesByProduct = new Map();
  for (const requested of req.body.items) {
    const quantity = Number(requested.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Sale quantities must be whole numbers greater than zero.' });
    quantitiesByProduct.set(String(requested.productId), (quantitiesByProduct.get(String(requested.productId)) || 0) + quantity);
  }
  const products = new Map();
  const unitsByStockGroup = new Map();
  for (const [productId, quantity] of quantitiesByProduct) {
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: `Product ${productId} was not found.` });
    products.set(productId, product);
    const groupId = stockGroupIdFor(product);
    unitsByStockGroup.set(groupId, (unitsByStockGroup.get(groupId) || 0) + quantity * Number(product.packSize || 1));
  }
  for (const [groupId, unitsRequired] of unitsByStockGroup) {
    const owner = await Product.findById(groupId);
    const fallback = [...products.values()].find((product) => stockGroupIdFor(product) === groupId);
    const stockOwner = owner || fallback;
    if (!stockOwner || stockOwner.quantity < unitsRequired) return res.status(400).json({ message: `Not enough stock for ${fallback?.name || 'this product'}. ${unitsRequired} units are required; ${stockOwner?.quantity || 0} units are in stock.` });
    await setStockGroupQuantity(groupId, stockOwner.quantity - unitsRequired);
  }
  for (const requested of req.body.items) {
    const product = products.get(String(requested.productId));
    const quantity = Number(requested.quantity);
    items.push({
      product: product._id, name: product.name, sku: product.sku, hsn: product.hsn, quantity, packSize: Number(product.packSize || 1),
      buyPrice: product.buyPrice, sellingPrice: product.sellingPrice, mrp: product.mrp, desiredProfit: product.desiredProfit, deliveryFee: product.deliveryFee,
      commissionRate: product.commissionRate, gstRate: product.gstRate, packagingCost: product.packagingCost,
      additionalCost: product.additionalCost,
      returnShippingCost: product.returnShippingCost,
    });
  }
  const customer = mongoose.isValidObjectId(req.body.customer) ? req.body.customer : null;
  const sale = await Sale.create({ platform, saleDate, customer, saleNumber: `SL-${Date.now().toString().slice(-8)}`, items });
  res.status(201).json(sale);
}));

app.post('/api/sales/:saleId/returns', asyncRoute(async (req, res) => {
  const sale = await Sale.findById(req.params.saleId);
  if (!sale) return res.status(404).json({ message: 'Sale not found.' });
  const item = sale.items.find((line) => String(line.product) === String(req.body.productId));
  if (!item) return res.status(404).json({ message: 'Product is not part of this sale.' });
  const quantity = Number(req.body.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Return quantity must be a whole number greater than zero.' });
  if (item.returnedQuantity + quantity > item.quantity) return res.status(400).json({ message: 'Return quantity exceeds the number of packs sold.' });
  const product = await Product.findById(item.product);
  if (product) {
    const groupId = stockGroupIdFor(product);
    const owner = await Product.findById(groupId) || product;
    await setStockGroupQuantity(groupId, owner.quantity + quantity * Number(item.packSize || 1));
  }
  item.returnedQuantity += quantity;
  await sale.save();
  res.json(sale);
}));

app.delete('/api/sales/:saleId/items/:itemIndex', asyncRoute(async (req, res) => {
  const sale = await Sale.findById(req.params.saleId);
  if (!sale) return res.status(404).json({ message: 'Sale not found.' });
  const itemIndex = Number(req.params.itemIndex);
  if (!Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= sale.items.length) return res.status(404).json({ message: 'Sale item not found.' });
  const [item] = sale.items.splice(itemIndex, 1);
  const unsoldQuantity = Math.max(0, item.quantity - item.returnedQuantity) * Number(item.packSize || 1);
  if (unsoldQuantity > 0) {
    const product = await Product.findById(item.product);
    if (product) {
      const groupId = stockGroupIdFor(product);
      const owner = await Product.findById(groupId) || product;
      await setStockGroupQuantity(groupId, owner.quantity + unsoldQuantity);
    }
  }
  if (sale.items.length === 0) {
    await Sale.findByIdAndDelete(sale._id);
    return res.json({ message: 'Sale item deleted; empty sale record removed.' });
  }
  await sale.save();
  res.json(sale);
}));

app.patch('/api/sales/:saleId', asyncRoute(async (req, res) => {
  const sale = await Sale.findById(req.params.saleId);
  if (!sale) return res.status(404).json({ message: 'Sale not found.' });
  const platforms = ['Flipkart', 'Amazon', 'Meesho', 'Other'];
  if (!platforms.includes(req.body.platform)) return res.status(400).json({ message: 'Choose a marketplace for this sale.' });
  const saleDateText = typeof req.body.saleDate === 'string' ? req.body.saleDate : '';
  const saleDate = /^\d{4}-\d{2}-\d{2}$/.test(saleDateText) ? new Date(`${saleDateText}T00:00:00.000Z`) : null;
  if (!saleDate || Number.isNaN(saleDate.getTime()) || saleDate.toISOString().slice(0, 10) !== saleDateText) return res.status(400).json({ message: 'Choose a valid sale date.' });
  if (Array.isArray(req.body.items)) {
    if (req.body.items.length === 0) return res.status(400).json({ message: 'A sale must contain at least one product.' });
    const productIds = new Set(sale.items.map((item) => String(item.product)));
    req.body.items.forEach((line) => { if (typeof line.productId === 'string' && mongoose.isValidObjectId(line.productId)) productIds.add(line.productId); });
    const stockProducts = await Product.find({ _id: { $in: [...productIds] } });
    const products = new Map(stockProducts.map((product) => [String(product._id), product]));
    const groupIds = new Set(stockProducts.map(stockGroupIdFor));
    const missingOwners = [...groupIds].filter((groupId) => !products.has(groupId));
    if (missingOwners.length) {
      const owners = await Product.find({ _id: { $in: missingOwners } });
      owners.forEach((product) => products.set(String(product._id), product));
    }
    const stockChanges = new Map();
    const newItems = [];
    const usedSourceIndexes = new Set();
    const addStockChange = (groupId, change) => stockChanges.set(groupId, (stockChanges.get(groupId) || 0) + change);
    for (const line of req.body.items) {
      if (!mongoose.isValidObjectId(line.productId)) return res.status(400).json({ message: 'Choose a valid product for every sale line.' });
      const productId = String(line.productId);
      const quantity = Number(line.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Sale quantities must be whole numbers greater than zero.' });
      const hasSource = Number.isInteger(line.sourceIndex);
      let previous = null;
      if (hasSource) {
        if (line.sourceIndex < 0 || line.sourceIndex >= sale.items.length || usedSourceIndexes.has(line.sourceIndex)) return res.status(400).json({ message: 'The sale item list changed. Refresh and try again.' });
        usedSourceIndexes.add(line.sourceIndex);
        previous = sale.items[line.sourceIndex];
        if (previous.returnedQuantity > 0 && String(previous.product) !== productId) return res.status(400).json({ message: 'A product with a processed return cannot be replaced.' });
        if (quantity < previous.returnedQuantity) return res.status(400).json({ message: 'Pack quantity cannot be less than the number already returned.' });
        const previousProduct = products.get(String(previous.product));
        addStockChange(stockGroupIdFor(previousProduct), (previous.quantity - previous.returnedQuantity) * Number(previous.packSize || 1));
      }
      const product = products.get(productId);
      if (!previous || String(previous.product) !== productId) {
        if (!product) return res.status(404).json({ message: 'A selected product could not be found in inventory.' });
        if (!hasSource || String(previous?.product) !== productId) {
          newItems.push({
            product: product._id, name: product.name, sku: product.sku, hsn: product.hsn, quantity, packSize: Number(product.packSize || 1),
            returnedQuantity: 0, buyPrice: product.buyPrice, sellingPrice: product.sellingPrice, mrp: product.mrp,
            desiredProfit: product.desiredProfit, deliveryFee: product.deliveryFee, commissionRate: product.commissionRate,
            gstRate: product.gstRate, packagingCost: product.packagingCost, additionalCost: product.additionalCost,
            returnShippingCost: product.returnShippingCost,
          });
          addStockChange(stockGroupIdFor(product), -quantity * Number(product.packSize || 1));
        }
      } else {
        const snapshot = previous.toObject();
        snapshot.quantity = quantity;
        newItems.push(snapshot);
        addStockChange(stockGroupIdFor(product), -(quantity - previous.returnedQuantity) * Number(previous.packSize || 1));
      }
    }
    for (let index = 0; index < sale.items.length; index += 1) {
      if (!usedSourceIndexes.has(index)) {
        const previous = sale.items[index];
        if (previous.returnedQuantity > 0) return res.status(400).json({ message: 'A product with a processed return cannot be removed from the sale.' });
        const previousProduct = products.get(String(previous.product));
        addStockChange(stockGroupIdFor(previousProduct), previous.quantity * Number(previous.packSize || 1));
      }
    }
    for (const [groupId, change] of stockChanges) {
      const product = products.get(groupId);
      if (product && product.quantity + change < 0) return res.status(400).json({ message: `Not enough stock for ${product.name}.` });
    }
    for (const [groupId, change] of stockChanges) {
      const product = products.get(groupId);
      if (product && change !== 0) {
        await setStockGroupQuantity(groupId, product.quantity + change);
      }
    }
    sale.items = newItems;
  }
  sale.platform = req.body.platform;
  sale.saleDate = saleDate;
  sale.customer = mongoose.isValidObjectId(req.body.customer) ? req.body.customer : null;
  await sale.save();
  res.json(sale);
}));

app.delete('/api/sales/:saleId', asyncRoute(async (req, res) => {
  const sale = await Sale.findById(req.params.saleId);
  if (!sale) return res.status(404).json({ message: 'Sale not found.' });
  for (const item of sale.items) {
    const restoreQuantity = Math.max(0, item.quantity - item.returnedQuantity) * Number(item.packSize || 1);
    if (!restoreQuantity) continue;
    const product = await Product.findById(item.product);
    if (product) {
      const groupId = stockGroupIdFor(product);
      const owner = await Product.findById(groupId) || product;
      await setStockGroupQuantity(groupId, owner.quantity + restoreQuantity);
    }
  }
  await Sale.deleteOne({ _id: sale._id });
  res.json({ message: 'Sale deleted and unreturned items restored to stock.' });
}));

app.get('/api/reports/monthly', asyncRoute(async (req, res) => {
  const selected = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
  const start = new Date(`${selected}-01T00:00:00.000Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const sales = await Sale.find({ $or: [
    { saleDate: { $gte: start, $lt: end } },
    { saleDate: { $exists: false }, createdAt: { $gte: start, $lt: end } },
  ] }).sort({ saleDate: -1, createdAt: -1 }).lean();
  const rows = sales.flatMap((sale) => sale.items.map((item, index) => saleItemRow(sale, item, index)));
  const totals = rows.reduce(addRow, emptyTotals(sales.length));
  const daily = {};
  rows.forEach((row) => {
    const day = new Date(row.date).getUTCDate();
    daily[day] ||= { day, revenue: 0, profit: 0 };
    daily[day].revenue = round(daily[day].revenue + row.totalPrice);
    daily[day].profit = round(daily[day].profit + row.profit);
  });
  res.json({ month: selected, totals, rows, daily: Object.values(daily).sort((a, b) => a.day - b.day) });
}));

// Bills (GST and without GST) between two dates, line by line, with buying cost and profit.
// Feeds the Sales report and its Excel download, which also carries GST return summaries.
app.get('/api/reports/sales', asyncRoute(async (req, res) => {
  const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime());
  if (!isDay(req.query.from) || !isDay(req.query.to)) return res.status(400).json({ message: 'Choose a valid From and To date.' });
  const start = new Date(`${req.query.from}T00:00:00.000Z`);
  const end = new Date(`${req.query.to}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  if (end <= start) return res.status(400).json({ message: 'The To date must be on or after the From date.' });
  if (end - start > 400 * 86_400_000) return res.status(400).json({ message: 'Choose a range of about a year or less.' });
  const invoices = await Invoice.find({ invoiceDate: { $gte: start, $lt: end } }).sort({ invoiceDate: 1, invoiceNumber: 1 }).lean();

  // Older bills did not save the buying cost: take it from the sale they came from, else the product's current cost.
  const missing = invoices.flatMap((invoice) => invoice.items.filter((item) => item.buyPrice == null && item.sku).map((item) => ({ invoice, item })));
  const saleIds = [...new Set(missing.filter(({ invoice }) => invoice.sale).map(({ invoice }) => String(invoice.sale)))];
  const sales = new Map((saleIds.length ? await Sale.find({ _id: { $in: saleIds } }).select('items.sku items.buyPrice').lean() : []).map((sale) => [String(sale._id), sale]));
  const skus = [...new Set(missing.map(({ item }) => item.sku))];
  const productCost = new Map((skus.length ? await Product.find({ sku: { $in: skus } }).select('sku buyPrice').lean() : []).map((product) => [product.sku, product.buyPrice]));
  const costOf = (invoice, item) => {
    if (item.buyPrice != null) return { cost: item.buyPrice, source: 'bill' };
    const fromSale = invoice.sale && sales.get(String(invoice.sale))?.items.find((line) => line.sku === item.sku)?.buyPrice;
    if (fromSale != null) return { cost: fromSale, source: 'sale' };
    if (item.sku && productCost.has(item.sku)) return { cost: productCost.get(item.sku), source: 'product' };
    return { cost: null, source: 'unknown' };
  };

  const rows = invoices.flatMap((invoice) => invoice.items.map((item) => {
    const gst = invoice.billType !== 'plain';
    const { cost, source } = costOf(invoice, item);
    const totalCost = cost == null ? null : round(cost * item.quantity);
    const tax = round((item.cgst || 0) + (item.sgst || 0) + (item.igst || 0));
    const taxableValue = gst ? item.taxableValue : item.total;
    return {
      date: invoice.invoiceDate, invoiceNumber: invoice.invoiceNumber, billType: gst ? 'gst' : 'plain',
      customer: invoice.customer?.name || '', customerGstin: gst ? invoice.customer?.gstin || '' : '',
      placeOfSupply: gst ? invoice.customer?.state || '' : '', interState: Boolean(invoice.interState),
      name: item.name, sku: item.sku || '', hsn: item.hsn || '', quantity: item.quantity,
      buyPrice: cost, totalCost, costSource: source,
      // Price per unit before GST, the same for bills whose prices included GST and bills that added it.
      unitPrice: item.rate ?? round(item.taxableValue / item.quantity), amount: item.total,
      gstRate: gst ? item.gstRate : 0, taxableValue,
      cgst: gst ? item.cgst || 0 : 0, sgst: gst ? item.sgst || 0 : 0, igst: gst ? item.igst || 0 : 0, tax: gst ? tax : 0,
      // GST collected belongs to the government, so profit is counted on the value before GST.
      profit: totalCost == null ? null : round(taxableValue - totalCost),
    };
  }));
  const invoiceTotals = invoices.map((invoice) => ({
    date: invoice.invoiceDate, invoiceNumber: invoice.invoiceNumber, billType: invoice.billType === 'plain' ? 'plain' : 'gst',
    customer: invoice.customer?.name || '', customerGstin: invoice.billType === 'plain' ? '' : invoice.customer?.gstin || '',
    placeOfSupply: invoice.billType === 'plain' ? '' : invoice.customer?.state || '', interState: Boolean(invoice.interState),
    grandTotal: invoice.totals?.grandTotal || 0, roundOff: invoice.totals?.roundOff || 0,
  }));
  const seller = await getSettings();
  res.json({ from: req.query.from, to: req.query.to, seller: { businessName: seller.businessName || '', gstin: seller.gstin || '', state: seller.state || '' }, rows, invoices: invoiceTotals });
}));

const settingsFields = ['businessName', 'logo', 'gstin', 'address', 'state', 'phone', 'email', 'invoicePrefix', 'bankDetails', 'terms'];
const getSettings = async () => (await Settings.findOne({ key: 'business' }).lean()) || new Settings().toObject();
const financialYear = (date) => {
  const year = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
};

app.get('/api/settings', asyncRoute(async (_req, res) => {
  res.json(await getSettings());
}));

app.put('/api/settings', asyncRoute(async (req, res) => {
  if (!validProductImage(req.body.logo)) return res.status(400).json({ message: 'Logo must be a PNG, JPEG, or WebP image under 2 MB after resizing.' });
  if (req.body.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(String(req.body.gstin).trim())) return res.status(400).json({ message: 'GSTIN must be 15 characters, starting with the 2-digit state code.' });
  const update = Object.fromEntries(settingsFields.filter((key) => req.body[key] !== undefined).map((key) => [key, req.body[key]]));
  const settings = await Settings.findOneAndUpdate({ key: 'business' }, { $set: update }, { upsert: true, new: true, runValidators: true }).lean();
  res.json(settings);
}));

app.get('/api/customers', asyncRoute(async (_req, res) => {
  // Start an empty customer list with one sample buyer so billing can be tried straight away.
  // The seed flag is claimed atomically, so parallel loads cannot add it twice and a deleted sample stays deleted.
  const seeded = await Counter.findOneAndUpdate({ _id: 'customer-seed' }, { $setOnInsert: { seq: 1 } }, { upsert: true });
  if (!seeded && !(await Customer.exists({ gstin: '19CVEPD2252E1ZY' }))) await Customer.create({ name: 'Sample Customer', gstin: '19CVEPD2252E1ZY', state: 'West Bengal' });
  res.json(await Customer.find().sort({ name: 1 }).lean());
}));

app.post('/api/customers', asyncRoute(async (req, res) => {
  const { name, phone = '', gstin = '', address = '', state = '' } = req.body;
  if (!String(name || '').trim()) return res.status(400).json({ message: 'Enter the customer name.' });
  if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(String(gstin).trim())) return res.status(400).json({ message: 'Customer GSTIN must be 15 characters.' });
  res.status(201).json(await Customer.create({ name, phone, gstin, address, state }));
}));

app.put('/api/customers/:id', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Customer not found.' });
  const { name, phone = '', gstin = '', address = '', state = '' } = req.body;
  if (!String(name || '').trim()) return res.status(400).json({ message: 'Enter the customer name.' });
  if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(String(gstin).trim())) return res.status(400).json({ message: 'Customer GSTIN must be 15 characters.' });
  const customer = await Customer.findByIdAndUpdate(req.params.id, { name, phone, gstin, address, state }, { new: true, runValidators: true }).lean();
  if (!customer) return res.status(404).json({ message: 'Customer not found.' });
  res.json(customer);
}));

app.delete('/api/customers/:id', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Customer not found.' });
  const customer = await Customer.findByIdAndDelete(req.params.id);
  if (!customer) return res.status(404).json({ message: 'Customer not found.' });
  // Issued invoices keep their own copy of the customer, so only sale links are cleared.
  await Sale.updateMany({ customer: customer._id }, { $set: { customer: null } });
  res.json({ ok: true });
}));

app.get('/api/invoices', asyncRoute(async (_req, res) => {
  // The list omits logos to stay light; open an invoice to get its full snapshot.
  const invoices = await Invoice.find().select('-seller.logo').sort({ invoiceDate: -1, createdAt: -1 }).lean();
  res.json(invoices);
}));

app.get('/api/invoices/:id', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Invoice not found.' });
  const invoice = await Invoice.findById(req.params.id).lean();
  if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });
  res.json(invoice);
}));

// Works out tax and line totals for a bill. With gstOnTop the price is before GST; otherwise it includes GST.
const priceBillLines = (lines, { interState, gstOnTop }) => lines.map((item) => {
  const { quantity } = item;
  if (quantity <= 0) return null;
  const gross = round(item.price * quantity);
  const gstRate = Number(item.gstRate || 0);
  const taxableValue = gstOnTop ? gross : round(gross / (1 + gstRate / 100));
  const tax = gstOnTop ? round(gross * gstRate / 100) : round(gross - taxableValue);
  const total = gstOnTop ? round(gross + tax) : gross;
  const half = round(tax / 2);
  return {
    name: item.name, sku: item.sku, hsn: item.hsn, packSize: item.packSize, quantity, gstRate, total,
    price: item.price, mrp: Number(item.mrp || item.price), buyPrice: item.buyPrice,
    rate: round(taxableValue / quantity), taxableValue,
    cgst: interState ? 0 : half, sgst: interState ? 0 : round(tax - half), igst: interState ? tax : 0,
  };
}).filter(Boolean);
const billTotals = (items) => {
  const sum = (key) => round(items.reduce((total, item) => total + item[key], 0));
  const exact = sum('total');
  const grandTotal = Math.round(exact);
  return {
    taxableValue: sum('taxableValue'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'),
    tax: round(sum('cgst') + sum('sgst') + sum('igst')), roundOff: round(grandTotal - exact), grandTotal,
  };
};
const optionalNumber = (value) => value === '' || value == null || !(Number(value) >= 0) ? undefined : Number(value);

// Edits an issued bill. The bill number, bill type, seller details and sale link stay as they were;
// the buyer, date and items are replaced and the tax is worked out again.
app.put('/api/invoices/:id', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Invoice not found.' });
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });
  const { customer = {}, invoiceDate } = req.body;
  const plain = invoice.billType === 'plain';
  if (!String(customer.name || '').trim()) return res.status(400).json({ message: 'Enter the customer name.' });
  if (!plain && customer.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(String(customer.gstin).trim())) return res.status(400).json({ message: 'Customer GSTIN must be 15 characters.' });
  const date = invoiceDate ? new Date(invoiceDate) : invoice.invoiceDate;
  if (Number.isNaN(date.getTime())) return res.status(400).json({ message: 'Enter a valid invoice date.' });
  // The financial year is part of the bill number, so the date has to stay inside it.
  const fy = financialYear(invoice.invoiceDate);
  if (financialYear(date) !== fy) return res.status(400).json({ message: `The bill date must stay in financial year ${fy}, because the bill number belongs to that year.` });
  if (!Array.isArray(req.body.items) || !req.body.items.length) return res.status(400).json({ message: 'Add at least one product to the bill.' });

  const lines = [];
  for (const requested of req.body.items) {
    const product = mongoose.isValidObjectId(requested.productId) ? await Product.findById(requested.productId).lean() : null;
    const name = String(requested.name || product?.name || '').trim().slice(0, 200);
    const quantity = Number(requested.quantity);
    const price = Number(requested.price);
    const gstRate = plain ? 0 : Number(requested.gstRate ?? 0);
    if (!name) return res.status(400).json({ message: 'Enter a product name for every line.' });
    if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Quantities must be whole numbers greater than zero.' });
    if (requested.price === '' || requested.price == null || !(price >= 0)) return res.status(400).json({ message: 'Enter a price for every item.' });
    if (!(gstRate >= 0 && gstRate <= 28)) return res.status(400).json({ message: 'GST rate must be between 0 and 28%.' });
    lines.push(product
      ? { name: product.name, sku: product.sku, hsn: plain ? '' : product.hsn, packSize: product.packSize, gstRate, quantity, price, mrp: product.mrp, buyPrice: product.buyPrice }
      // Lines kept from the original bill carry their snapshot (SKU, pack size, MRP, cost) back with them.
      : {
        name, sku: String(requested.sku || '').slice(0, 60), hsn: plain ? '' : String(requested.hsn || '').replace(/\D/g, '').slice(0, 8),
        packSize: Math.max(1, Number.parseInt(requested.packSize, 10) || 1), gstRate, quantity, price,
        mrp: optionalNumber(requested.mrp) ?? price, buyPrice: optionalNumber(requested.buyPrice),
      });
  }
  const interState = !plain && Boolean(invoice.seller?.state && customer.state && invoice.seller.state !== customer.state);
  const items = priceBillLines(lines, { interState, gstOnTop: req.body.gstOnTop === true });
  invoice.set({
    invoiceDate: date, interState, items, totals: billTotals(items),
    customer: plain
      ? { name: customer.name, address: customer.address, phone: customer.phone, gstin: '', state: '' }
      : { name: customer.name, address: customer.address, gstin: customer.gstin, state: customer.state, phone: customer.phone },
  });
  await invoice.save();
  res.json(invoice.toObject());
}));

app.post('/api/invoices', asyncRoute(async (req, res) => {
  const { saleId, customer = {}, invoiceDate } = req.body;
  // 'plain' bills carry no GST: no GSTIN, no tax split, and their own number series.
  const billType = req.body.billType === 'plain' ? 'plain' : 'gst';
  if (!String(customer.name || '').trim()) return res.status(400).json({ message: 'Enter the customer name.' });
  if (billType === 'plain' && saleId) return res.status(400).json({ message: 'A bill without GST is made from products, not from a sale.' });
  if (customer.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(String(customer.gstin).trim())) return res.status(400).json({ message: 'Customer GSTIN must be 15 characters.' });
  // The New bill form sends one GST rate for the whole bill; without it each product's own rate is used.
  const billRate = req.body.gstRate === undefined || req.body.gstRate === null || req.body.gstRate === '' ? null : Number(req.body.gstRate);
  if (billRate !== null && !(billRate >= 0 && billRate <= 28)) return res.status(400).json({ message: 'GST rate must be between 0 and 28%.' });
  const lineRate = (product) => billType === 'plain' ? 0 : billRate ?? Number(product?.gstRate || 0);
  // A bill comes either from a recorded sale or straight from products picked on the Invoices page.
  let sale = null;
  let lines;
  if (saleId) {
    if (!mongoose.isValidObjectId(saleId)) return res.status(400).json({ message: 'Choose a valid sale.' });
    const existing = await Invoice.findOne({ sale: saleId }).lean();
    if (existing) return res.json(existing);
    sale = await Sale.findById(saleId).lean();
    if (!sale) return res.status(404).json({ message: 'Sale not found.' });
    // Older sales have no MRP saved; fall back to the product's current MRP.
    const saleProducts = new Map((await Product.find({ _id: { $in: sale.items.map((item) => item.product) } }).select('mrp').lean()).map((product) => [String(product._id), product.mrp]));
    lines = sale.items.map((item) => ({ ...item, quantity: item.quantity - item.returnedQuantity, price: item.sellingPrice, mrp: item.mrp || saleProducts.get(String(item.product)), buyPrice: item.buyPrice }));
  } else {
    if (!Array.isArray(req.body.items) || !req.body.items.length) return res.status(400).json({ message: 'Add at least one product to the bill.' });
    lines = [];
    for (const requested of req.body.items) {
      const product = mongoose.isValidObjectId(requested.productId) ? await Product.findById(requested.productId).lean() : null;
      // Bills made from the New bill form may name an item that is not in inventory.
      const typedName = String(requested.name || '').trim().slice(0, 200);
      if (!product && (billType === 'plain' || typedName)) {
        const quantity = Number(requested.quantity);
        const price = Number(requested.price);
        if (!typedName) return res.status(400).json({ message: 'Enter a product name for every line.' });
        if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Quantities must be whole numbers greater than zero.' });
        if (requested.price === '' || requested.price == null || !(price >= 0)) return res.status(400).json({ message: 'Enter a price for every item.' });
        lines.push({ name: typedName, sku: '', hsn: billType === 'plain' ? '' : String(requested.hsn || '').replace(/\D/g, '').slice(0, 8), packSize: 1, gstRate: lineRate(null), quantity, price, mrp: price });
        continue;
      }
      if (!product) return res.status(404).json({ message: 'Choose a valid product for every line.' });
      const quantity = Number(requested.quantity);
      const price = Number(requested.price ?? product.sellingPrice);
      if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ message: 'Quantities must be whole numbers greater than zero.' });
      if (!(price >= 0)) return res.status(400).json({ message: 'Enter a valid price.' });
      if (billType === 'plain' && (requested.price === '' || requested.price === null || requested.price === undefined)) return res.status(400).json({ message: 'Enter a price for every item.' });
      lines.push({ name: billType === 'plain' && typedName ? typedName : product.name, sku: product.sku, hsn: product.hsn, packSize: product.packSize, gstRate: lineRate(product), quantity, price, mrp: product.mrp, buyPrice: product.buyPrice });
    }
  }
  const seller = await getSettings();
  const date = invoiceDate ? new Date(invoiceDate) : new Date();
  if (Number.isNaN(date.getTime())) return res.status(400).json({ message: 'Enter a valid invoice date.' });
  const interState = billType === 'gst' && Boolean(seller.state && customer.state && seller.state !== customer.state);

  // Selling prices are GST-inclusive, so the taxable value is backed out of each line total.
  // The New bill form sends prices before GST instead (gstOnTop), and GST is added to them.
  const gstOnTop = !saleId && req.body.gstOnTop === true;
  const items = priceBillLines(lines, { interState, gstOnTop });
  if (!items.length) return res.status(400).json({ message: 'Every item in this sale has been returned, so there is nothing to bill.' });
  const totals = billTotals(items);
  const fy = financialYear(date);
  const counter = await Counter.findOneAndUpdate({ _id: `${billType === 'plain' ? 'bill' : 'invoice'}-${fy}` }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  const prefix = seller.invoicePrefix || 'AE';
  const invoice = await Invoice.create({
    invoiceNumber: `${billType === 'plain' ? `${prefix}-B` : prefix}/${fy}/${String(counter.seq).padStart(4, '0')}`,
    billType, sale: sale?._id || null, saleNumber: sale?.saleNumber || '', invoiceDate: date, interState,
    seller: Object.fromEntries(settingsFields.filter((key) => key !== 'invoicePrefix').map((key) => [key, seller[key] || ''])),
    customer: billType === 'plain'
      ? { name: customer.name, address: customer.address, phone: customer.phone, gstin: '', state: '' }
      : { name: customer.name, address: customer.address, gstin: customer.gstin, state: customer.state, phone: customer.phone },
    items, totals,
  });
  res.status(201).json(invoice.toObject());
}));

app.delete('/api/invoices/:id', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Invoice not found.' });
  const invoice = await Invoice.findByIdAndDelete(req.params.id);
  if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });
  res.status(204).end();
}));

app.use(express.static(path.join(rootDir, '../dist')));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(rootDir, '../dist/index.html'), (error) => { if (error) next(); });
});

app.use((err, _req, res, _next) => {
  if (err?.code === 11000) return res.status(409).json({ message: 'That SKU is already in use.' });
  if (err instanceof mongoose.Error.ValidationError) return res.status(400).json({ message: err.message });
  if (err instanceof mongoose.Error.MongooseServerSelectionError || err?.message?.startsWith('MONGODB_URI is not configured')) {
    console.error('MongoDB connection unavailable:', err.message);
    return res.status(503).json({ message: 'Could not connect to MongoDB. Check the MONGODB_URI environment variable and MongoDB Atlas network access.' });
  }
  console.error(err);
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
});

if (!process.env.VERCEL) {
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`Meridian API listening on http://localhost:${port}`));
}

export default app;
