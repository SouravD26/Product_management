// Per-line sale figures used by the monthly report and the assistant, so both always agree.
export const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

export const saleItemRow = (sale, item, index) => {
  const packSize = Number(item.packSize || 1);
  const netQuantity = item.quantity - item.returnedQuantity;
  const netUnits = netQuantity * packSize;
  const returnedUnits = item.returnedQuantity * packSize;
  const totalPrice = round(item.sellingPrice * netQuantity);
  const gstRate = Number(item.gstRate || 0);
  const gstAmount = round(totalPrice * (gstRate / (100 + gstRate)));
  const overallCost = round(item.buyPrice * netQuantity);
  const delivery = round(item.deliveryFee * item.quantity);
  const commission = round(totalPrice * Number(item.commissionRate ?? 15) / 100);
  const packaging = round(Number(item.packagingCost || 0) * item.quantity);
  const additionalCost = round(Number(item.additionalCost || 0) * item.quantity);
  const returnShipping = round(Number(item.returnShippingCost || 0) * item.returnedQuantity);
  const desiredProfit = round(Number(item.desiredProfit || 0) * netQuantity);
  return {
    id: `${sale._id}-${index}`, saleId: sale._id, itemIndex: index, productId: item.product,
    date: sale.saleDate || sale.createdAt, saleNumber: sale.saleNumber, platform: sale.platform,
    name: item.name, sku: item.sku, hsn: item.hsn, quantity: item.quantity, packSize,
    returnedQuantity: item.returnedQuantity, netQuantity, netUnits, returnedUnits, buyPrice: item.buyPrice,
    totalPrice, gstAmount, overallCost, deliveryFee: delivery, commission, packagingCost: packaging, additionalCost,
    returnShippingCost: returnShipping, gstRate, desiredProfit,
    profit: desiredProfit,
  };
};

export const emptyTotals = (orders = 0) => ({ orders, units: 0, returnedUnits: 0, revenue: 0, cost: 0, delivery: 0, commission: 0, packaging: 0, additionalCost: 0, returnShipping: 0, gst: 0, desiredProfit: 0, profit: 0 });
export const addRow = (acc, row) => ({
  orders: acc.orders,
  units: acc.units + row.netUnits,
  returnedUnits: acc.returnedUnits + row.returnedUnits,
  revenue: round(acc.revenue + row.totalPrice),
  cost: round(acc.cost + row.overallCost),
  delivery: round(acc.delivery + row.deliveryFee),
  commission: round(acc.commission + row.commission),
  packaging: round(acc.packaging + row.packagingCost),
  additionalCost: round(acc.additionalCost + row.additionalCost),
  returnShipping: round(acc.returnShipping + row.returnShippingCost),
  gst: round(acc.gst + row.gstAmount),
  desiredProfit: round(acc.desiredProfit + row.desiredProfit),
  profit: round(acc.profit + row.profit),
});
