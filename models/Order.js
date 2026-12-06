const mongoose = require("mongoose");

const OrderSchema = new mongoose.Schema({
  orderid: { type: String, index: true, unique: true },
  email: { type: String },
  paymentId: { type: String, unique: true, sparse: true },
  consumed: { type: Boolean, default: false },
  fulfillmentError: { type: String },
  selected: Object,
  couponWeekStart: { type: String, required: true },
});
OrderSchema.index({ orderid: 1, email: 1 });
const OrderModel = mongoose.model("order", OrderSchema);

module.exports.saveOrder = async function (orderid, selected, couponWeekStart, email) {
  await OrderModel.updateOne(
    { orderid },
    {
      $set: { email, selected, couponWeekStart, consumed: false },
      $unset: { paymentId: "" },
    },
    { upsert: true }
  );
};
module.exports.getOrder = async function (orderid) {
  return await OrderModel.findOne({ orderid });
};
module.exports.claimOrder = async function (orderid, email, paymentId) {
  return await OrderModel.findOneAndUpdate(
    { orderid, email, consumed: false },
    { $set: { consumed: true, paymentId } },
    { new: true }
  );
};
module.exports.setFulfillmentError = async function (orderid, reason) {
  return await OrderModel.updateOne(
    { orderid },
    { $set: { fulfillmentError: String(reason).slice(0, 500) } }
  );
};
module.exports.deleteOrder = async function (orderid) {
  await OrderModel.deleteOne({ orderid });
};
