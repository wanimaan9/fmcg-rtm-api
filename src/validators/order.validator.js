// Validates the POST /api/v1/orders body and converts it into clean camelCase
// values for the service. Throws ValidationError (400) listing every problem.
const { ValidationError } = require("../utils/errors");
const { checkRequiredString, isPlainObject } = require("./common");

const MAX_ITEMS_PER_ORDER = 50;
const MAX_QTY_PER_ITEM = 100000;

function validateCreateOrderRequest(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError("Request body must be a JSON object", [
      "Send sales_rep_id, outlet_id and items as JSON",
    ]);
  }

  const errors = [];

  const repIdError = checkRequiredString(body.sales_rep_id, "sales_rep_id");
  if (repIdError) errors.push(repIdError);

  const outletIdError = checkRequiredString(body.outlet_id, "outlet_id");
  if (outletIdError) errors.push(outletIdError);

  const items = [];
  if (body.items === undefined) {
    errors.push("items is required");
  } else if (!Array.isArray(body.items) || body.items.length === 0) {
    errors.push("items must be a non-empty array");
  } else if (body.items.length > MAX_ITEMS_PER_ORDER) {
    errors.push(`items cannot contain more than ${MAX_ITEMS_PER_ORDER} entries`);
  } else {
    const seenSkuCodes = new Set();

    body.items.forEach((item, index) => {
      const label = `items[${index}]`;
      if (!isPlainObject(item)) {
        errors.push(`${label} must be an object with sku_code and qty`);
        return;
      }

      const skuError = checkRequiredString(item.sku_code, `${label}.sku_code`);
      if (skuError) errors.push(skuError);

      // Strict: qty must be a JSON number and a whole number of units.
      const qtyIsValid =
        typeof item.qty === "number" && Number.isInteger(item.qty) && item.qty >= 1 && item.qty <= MAX_QTY_PER_ITEM;
      if (!qtyIsValid) {
        errors.push(`${label}.qty must be a whole number between 1 and ${MAX_QTY_PER_ITEM}`);
      }

      if (skuError || !qtyIsValid) return;

      const skuCode = item.sku_code.trim();
      if (seenSkuCodes.has(skuCode)) {
        errors.push(`${label}.sku_code ${skuCode} appears more than once; combine it into one line`);
        return;
      }
      seenSkuCodes.add(skuCode);
      items.push({ skuCode, qty: item.qty });
    });
  }

  if (errors.length > 0) {
    throw new ValidationError("Invalid order request", errors);
  }

  return {
    salesRepId: body.sales_rep_id.trim(),
    outletId: body.outlet_id.trim(),
    items,
  };
}

module.exports = { validateCreateOrderRequest, MAX_ITEMS_PER_ORDER, MAX_QTY_PER_ITEM };
