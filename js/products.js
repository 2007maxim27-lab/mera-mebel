// Данные всех страниц загружаются из SQLite через FastAPI; в JS нет каталога-дубля.
const CATEGORY_NAMES = {
  sofas: "Диваны", armchairs: "Кресла", tables: "Столы",
  beds: "Кровати", storage: "Шкафы и хранение",
};
let PRODUCTS = [];
let productsError = null;
const productsReady = (async () => {
  if (document.getElementById("catalog-list")) return [];
  try {
    const response = await fetch("/api/products", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Ошибка сервера ${response.status}`);
    PRODUCTS = await response.json();
    return PRODUCTS;
  } catch (error) {
    productsError = error;
    return [];
  }
})();
function findProductById(id) {
  return PRODUCTS.find((item) => item.id === Number(id)) || null;
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}
function renderProductCard(product) {
  return `<article class="product-card"><button class="heart" type="button" data-like="${product.id}" aria-label="В избранное">♡</button>
    <img class="product-card__image" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.alt)}" width="400" height="300" loading="lazy">
    <div class="product-card__body">
      <p class="product-card__category">${escapeHtml(CATEGORY_NAMES[product.category] || product.category)}</p>
      <h3 class="product-card__title"><a href="product.html?id=${product.id}">${escapeHtml(product.name)}</a></h3>
      <p class="product-card__size">${formatSize(product)}</p>
      <p class="product-card__price">${formatPrice(product.price)}</p>
      <div class="product-card__actions"><a class="button button--small button--secondary" href="product.html?id=${product.id}">Подробнее</a>
      <button type="button" class="button button--small" data-add-to-cart="${product.id}">В корзину</button></div>
    </div></article>`;
}
