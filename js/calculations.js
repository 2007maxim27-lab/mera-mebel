// Pure calculations shared by the UI and the examples in tests/calculations.cjs.
function checkoutTotal({ subtotal, floor, elevator, assembly, lines, deliveryPrice, freeFrom }) {
  const delivery = subtotal === 0 || subtotal >= freeFrom ? 0 : deliveryPrice;
  const lifting = elevator ? 0 : Math.max(0, floor - 1) * 150;
  const build = assembly ? lines.reduce((sum, { price, qty }) =>
    sum + Math.max(1500, Math.round(price / 10)) * qty, 0) : 0;
  return { delivery, lifting, assembly: build, total: subtotal + delivery + lifting + build };
}

function footprintCells(item, product, cellSize = 25) {
  const cols = Math.ceil((item.rotated ? product.depth : product.width) / cellSize);
  const rows = Math.ceil((item.rotated ? product.width : product.depth) / cellSize);
  const cells = [];
  for (let y = item.y; y < item.y + rows; y++) {
    for (let x = item.x; x < item.x + cols; x++) cells.push(x + "," + y);
  }
  return cells;
}

function openingCells(room, cellSize = 25) {
  const cols = Math.floor(room.width / cellSize), rows = Math.floor(room.length / cellSize);
  const blocked = new Set();
  for (const { wall, offset, width } of room.interior?.openings || []) {
    const horizontal = wall === "top" || wall === "bottom";
    const end = Math.min(horizontal ? cols : rows, Math.ceil((offset + width) / cellSize));
    for (let i = Math.floor(offset / cellSize); i < end; i++) {
      const x = horizontal ? i : wall === "left" ? 0 : cols - 1;
      const y = horizontal ? (wall === "top" ? 0 : rows - 1) : i;
      blocked.add(x + "," + y);
    }
  }
  return blocked;
}
if (typeof module !== "undefined") module.exports = { checkoutTotal, footprintCells, openingCells };
