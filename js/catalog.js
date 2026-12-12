// Сервер отбирает товары, браузер сортирует результат и отмечает избранное.
const filterForm = document.getElementById("catalog-filter");
const sortSelect = document.getElementById("sort");
const catalogList = document.getElementById("catalog-list");
const catalogCount = document.getElementById("catalog-count");
const emptyMessage = document.getElementById("catalog-empty");
let catalogItems = [];
function readNumber(id) {
  const value = document.getElementById(id).value.trim();
  return value === "" ? null : Number(value);
}
function checkPrice(value) {
  if (value === "") return "";
  if (!Number.isFinite(Number(value))) return "Введите число";
  if (Number(value) < 0) return "Цена не может быть отрицательной";
  return "";
}
function validateFilter() {
  return validateFields({
    "price-min": checkPrice,
    "price-max": (value) => {
      const problem = checkPrice(value);
      if (problem) return problem;
      const min = readNumber("price-min");
      return value !== "" && min !== null && Number(value) < min ? "Максимальная цена меньше минимальной" : "";
    },
    "max-width": (value) => {
      if (value === "") return "";
      const width = Number(value);
      return !Number.isFinite(width) || width < 30 || width > 500 ? "Ширина от 30 до 500 см" : "";
    },
  });
}
const searchBox = document.getElementById("query");
const onlyFav = document.getElementById("only-fav");
let controller, pending;
function renderResults() {
  const visible = onlyFav.checked ? PRODUCTS.filter(p => liked.has(p.id)) : PRODUCTS;
  catalogList.innerHTML = visible.map((product, order) =>
    `<li data-pid="${product.id}" data-price="${product.price}" data-width="${product.width}" data-name="${escapeHtml(product.name)}" data-order="${order}">${renderProductCard(product)}</li>`).join("");
  catalogItems = Array.from(catalogList.children);
  catalogCount.textContent = "Найдено: " + visible.length;
  emptyMessage.hidden = visible.length > 0;
  applySort();
  refreshHearts();
}
async function applyFilter() {
  clearTimeout(pending);
  controller?.abort();
  if (!validateFilter()) return;
  const params = new URLSearchParams();
  for (const [id, key] of Object.entries({query:"q",category:"category","price-min":"min_price","price-max":"max_price","max-width":"max_width"})) {
    const value = document.getElementById(id).value.trim();
    if (value) params.set(key,value);
  }
  rememberCatalog();
  controller = new AbortController();
  const {signal} = controller;
  catalogCount.textContent = "Ищем…";
  try {
    const response = await fetch("/api/products?" + params, {signal});
    if (!response.ok) throw Error();
    const rows = await response.json();
    if (signal.aborted) return;
    PRODUCTS = rows;
    renderResults();
  } catch (error) {
    if (signal.aborted) return;
    PRODUCTS = [];
    renderResults();
    emptyMessage.hidden = true;
    catalogCount.textContent = "Не удалось получить товары. Проверьте фильтры и повторите поиск.";
  }
}
function applySort() {
  const sorted = catalogItems.slice();
  switch (sortSelect.value) {
    case "price-asc": sorted.sort((a, b) => a.dataset.price - b.dataset.price); break;
    case "price-desc": sorted.sort((a, b) => b.dataset.price - a.dataset.price); break;
    case "name": sorted.sort((a, b) => a.dataset.name.localeCompare(b.dataset.name, "ru")); break;
    case "width": sorted.sort((a, b) => a.dataset.width - b.dataset.width); break;
    default: sorted.sort((a, b) => a.dataset.order - b.dataset.order);
  }
  sorted.forEach((item) => catalogList.appendChild(item));
}
filterForm.addEventListener("submit", (event) => { event.preventDefault(); if (validateFilter()) applyFilter(); });
filterForm.addEventListener("reset", () => setTimeout(() => {
  filterForm.querySelectorAll(".field__input").forEach(clearFieldError);
  applyFilter();
}));
function rememberCatalog() {
  const url = new URL(location.href);
  if (onlyFav.checked) url.searchParams.set("favorites","1"); else url.searchParams.delete("favorites");
  for (const id of ["query","category","price-min","price-max","max-width","sort"]) {
    const field = document.getElementById(id);
    if (field.value && !(id === "sort" && field.selectedIndex === 0)) url.searchParams.set(id,field.value);
    else url.searchParams.delete(id);
  }
  history.replaceState(history.state,"",url);
}
sortSelect.addEventListener("change", () => { applySort(); rememberCatalog(); });
clearErrorsOnInput(filterForm);
const params = new URLSearchParams(location.search);
onlyFav.checked = params.has("favorites");
for (const field of ["query","price-min","price-max","max-width","sort"]) {
  if (params.has(field)) document.getElementById(field).value = params.get(field);
}
if (CATEGORY_NAMES[params.get("category")]) document.getElementById("category").value = params.get("category");
applyFilter();
searchBox.oninput = () => {
  controller?.abort();
  clearTimeout(pending);
  pending = setTimeout(applyFilter, 200);
};
document.getElementById("category").onchange = applyFilter;
onlyFav.onchange = () => { rememberCatalog(); renderResults(); };
window.addEventListener("favorites-ready", () => { if (onlyFav.checked && PRODUCTS.length) renderResults(); });
