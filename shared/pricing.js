// Pricing maths shared by the dashboard (browser) and the assistant (server), so both always agree.
// Marketplace pricing, the way Indian seller calculators (Flipkart/Meesho/Amazon) work:
// - selling price (SP) is what the customer pays, GST-inclusive
// - commission is charged on the full SP; the marketplace adds 18% GST on its commission and delivery fee
// - the seller remits output GST = SP × gst / (100 + gst)
// - returned orders: no sale, commission refunded, forward delivery + packaging + other spend are lost,
//   return shipping is charged, and damaged returns also lose the product cost.
export const FEE_GST = 0.18;
export const num = (v) => Number(v) || 0;
export const pricingInputs = (product) => {
  const returns = Math.min(1, Math.max(0, num(product.customerReturnRate) / 100));
  const good = Math.max(0, product.goodReturnRate === '' || product.goodReturnRate == null ? 100 : num(product.goodReturnRate));
  const damaged = Math.max(0, num(product.damagedReturnRate));
  const goodShare = good + damaged > 0 ? good / (good + damaged) : 1;
  const commission = Math.min(1, Math.max(0, num(product.commissionRate ?? 15) / 100));
  const gst = Math.max(0, num(product.gstRate) / 100);
  return { returns, goodShare, commission, gst, buy: num(product.buyPrice), delivery: num(product.deliveryFee), packaging: num(product.packagingCost), additional: num(product.additionalCost), returnShipping: num(product.returnShippingCost) };
};
// Full per-order breakdown at a given selling price.
export const priceBreakdown = (product, sellingPrice) => {
  const f = pricingInputs(product);
  const sp = num(sellingPrice);
  const gstAmount = sp * f.gst / (1 + f.gst);
  const commission = sp * f.commission;
  const feeGst = (commission + f.delivery) * FEE_GST;
  const settlement = sp - commission - f.delivery - feeGst;
  const keptProfit = settlement - gstAmount - f.buy - f.packaging - f.additional;
  const returnLoss = f.delivery * (1 + FEE_GST) + f.packaging + f.additional + f.returnShipping + f.buy * (1 - f.goodShare);
  const expectedProfit = (1 - f.returns) * keptProfit - f.returns * returnLoss;
  return { sp, gstAmount, commission, feeGst, delivery: f.delivery, settlement, buy: f.buy, packaging: f.packaging, additional: f.additional, keptProfit, returnLoss, returns: f.returns, expectedProfit, expectedPerKept: f.returns < 1 ? expectedProfit / (1 - f.returns) : 0, margin: sp > 0 ? keptProfit / sp * 100 : 0 };
};
// Solves priceBreakdown(SP).expectedProfit = desiredProfit × kept rate for SP (the function is linear in SP).
export const suggestedSellingPrice = (product) => {
  const f = pricingInputs(product);
  const kept = 1 - f.returns;
  const perRupee = kept * (1 / (1 + f.gst) - f.commission * (1 + FEE_GST));
  if (perRupee <= 0) return null;
  const fixed = kept * (f.delivery * (1 + FEE_GST) + f.buy + f.packaging + f.additional)
    + f.returns * (f.delivery * (1 + FEE_GST) + f.packaging + f.additional + f.returnShipping + f.buy * (1 - f.goodShare));
  const price = (num(product.desiredProfit) * kept + fixed) / perRupee;
  return Math.ceil((price - 1e-9) * 100) / 100;
};
