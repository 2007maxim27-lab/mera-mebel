// общие функции для всех страниц: корзина, форматирование, ошибки полей, курсы валют
const GUEST_CART = "mera-cart";
let CART_STORAGE_KEY = GUEST_CART;
const MAX_ITEM_QUANTITY = 20;
const CBR_RATES_URL = "https://www.cbr-xml-daily.ru/daily_json.js";
const SHOWN_CURRENCIES = [
  { code: "USD", sign: "$" },
  { code: "EUR", sign: "€" },
  { code: "CNY", sign: "¥" },
];

/* ----- Форматирование ----- */
function formatPrice(value) {
  return `${Math.round(value).toLocaleString("ru-RU")} ₽`;
}

function formatSize(product) {
  return `${product.width} × ${product.depth} × ${product.height} см`;
}

/* ----- Корзина (хранится в localStorage) ----- */
function readCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_STORAGE_KEY));
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter(([id,qty]) =>
      /^[1-9][0-9]*$/.test(id) && Number.isInteger(qty) && qty >= 1 && qty <= MAX_ITEM_QUANTITY));
  } catch {
    return {};
  }
}

let cartPending = Promise.resolve();
function saveCart(cart) {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // хранилище недоступно (приватный режим), корзина живет до перезагрузки
  }
  updateCartCounter(cart);
  window.dispatchEvent(new Event("mera-cart-change"));
  if (window.MeraAuth?.user && window.MeraAuth?.csrf) {
    cartPending = cartPending.then(() => window.MeraAuth.request("/api/cart", {
      method: "PUT", keepalive: true,
      body: JSON.stringify({ items: Object.entries(cart).map(([id, qty]) => ({ product_id: Number(id), quantity: qty })) }),
    })).catch((error) => console.warn("Не удалось сохранить корзину в профиле:", error));
  }
}

async function addToCart(productId, quantity = 1) {
  await window.MeraAuth?.ready;
  const cart = readCart();
  const current = cart[productId] || 0;
  cart[productId] = Math.min(current + quantity, MAX_ITEM_QUANTITY);
  saveCart(cart);
  return cart[productId] - current;
}

function countCartItems(cart) {
  return Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);
}

function updateCartCounter(cart = readCart()) {
  const total = countCartItems(cart);
  document.querySelectorAll("[data-cart-count]").forEach((counter) => {
    counter.textContent = total;
  });
}

function initAddToCartButtons() {
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-add-to-cart]");
    if (!button) return;
    button.disabled = true;
    const added = await addToCart(button.dataset.addToCart);
    const original = button.textContent;
    button.textContent = added ? "Добавлено ✓" : "Уже 20 шт.";
    button.disabled = true;
    setTimeout(() => { button.textContent = original; button.disabled = false; }, 1000);
  });
}

/* ----- Ошибки рядом с полями формы ----- */
function getErrorElement(input) {
  return document.getElementById(`${input.id}-error`);
}

function showFieldError(input, message) {
  input.closest(".field").classList.add("field--invalid");
  input.setAttribute("aria-invalid", "true");
  getErrorElement(input).textContent = message;
}

function clearFieldError(input) {
  input.closest(".field").classList.remove("field--invalid");
  input.removeAttribute("aria-invalid");
  getErrorElement(input).textContent = "";
}

// Проверяет набор полей. rules: { id: (value, input) => "текст ошибки" | "" }
function validateFields(rules) {
  let firstInvalid = null;
  Object.entries(rules).forEach(([id, check]) => {
    const input = document.getElementById(id);
    const message = check(input.value.trim(), input);
    if (message) {
      showFieldError(input, message);
      firstInvalid = firstInvalid || input;
    } else {
      clearFieldError(input);
    }
  });
  if (firstInvalid) {
    firstInvalid.focus();
  }
  return firstInvalid === null;
}

function clearErrorsOnInput(form) {
  form.querySelectorAll(".field__input, input[type='checkbox']").forEach((input) => {
    input.addEventListener("input", () => {
      if (input.getAttribute("aria-invalid")) {
        clearFieldError(input);
      }
    });
  });
}

/* ----- Курсы валют ЦБ РФ (внешний API) ----- */
let ratesRequest = null;

async function requestRates() {
  const response = await fetch(CBR_RATES_URL);
  if (!response.ok) {
    throw new Error(`Сервер ответил кодом ${response.status}`);
  }
  const data = await response.json();
  const rates = {};
  SHOWN_CURRENCIES.forEach(({ code }) => {
    const currency = data.Valute[code];
    rates[code] = currency.Value / currency.Nominal;
  });
  return { date: new Date(data.Date), rates };
}

// один запрос на страницу, если ошибка то следующий вызов попробует заново
function loadRates() {
  if (!ratesRequest) {
    ratesRequest = requestRates().catch((error) => {
      ratesRequest = null;
      throw error;
    });
  }
  return ratesRequest;
}

// показывает сумму в валютах в блоке box. возвращает функцию для перещета
function initCurrencyBox(box, getAmount) {
  const content = box.querySelector("[data-currency-content]");

  function renderLoading() {
    content.innerHTML = '<p class="loader">Загружаем курсы ЦБ РФ…</p>';
  }

  function renderError(error) {
    content.innerHTML = `
      <p class="currency__error">Не удалось получить курсы валют: ${error.message}.
      Проверьте подключение к интернету. Цены в рублях остаются актуальными.</p>
      <button type="button" class="button button--small button--secondary">Повторить</button>`;
    content.querySelector("button").addEventListener("click", refresh);
  }

  function renderRates({ date, rates }) {
    const amount = getAmount();
    const items = SHOWN_CURRENCIES.map(({ code, sign }) => {
      const converted = (amount / rates[code]).toLocaleString("ru-RU", { maximumFractionDigits: 0 });
      return `<li>${converted} ${sign} <span class="visually-hidden">${code}</span></li>`;
    }).join("");
    content.innerHTML = `
      <ul class="currency__list">${items}</ul>
      <p class="currency__note">Курс ЦБ РФ на ${date.toLocaleDateString("ru-RU")}. Оплата — только в рублях.</p>`;
  }

  async function refresh() {
    renderLoading();
    try {
      renderRates(await loadRates());
    } catch (error) {
      renderError(error.name === "TypeError" ? new Error("сеть недоступна") : error);
    }
  }

  refresh();
  return refresh;
}

document.addEventListener("DOMContentLoaded", () => {
  updateCartCounter();
  initAddToCartButtons();
});
document.querySelector(".back-link")?.addEventListener("click", event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const local = document.referrer && new URL(document.referrer).origin === location.origin;
  if (local && history.length > 1 && document.referrer !== location.href) {
    event.preventDefault();
    history.back();
  }
});
window.addEventListener("storage", event => {
  if (event.key === "mera-auth-change") { location.reload(); return; }
  if (event.key === CART_STORAGE_KEY) {
    updateCartCounter();
    window.dispatchEvent(new Event("mera-cart-change"));
  }
});
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  if (document.querySelector("#profile-panel, [data-planner-root]")) location.reload();
  else {
    updateCartCounter();
    window.dispatchEvent(new Event("mera-cart-change"));
  }
});
let liked = new Set();
function refreshHearts() {
  document.querySelectorAll("[data-like]").forEach(b=>{
    const on=liked.has(+b.dataset.like);
    b.textContent=on?"♥":"♡";
    b.setAttribute("aria-pressed",String(on));
    b.setAttribute("aria-label",(on?"Убрать из избранного: ":"В избранное: ")+(findProductById(b.dataset.like)?.name||"товар"));
  });
  const link=document.querySelector("#fav-link");
  if(link) link.textContent="♡ Избранное · "+liked.size;
}
function notifyLikes(){
  refreshHearts();
  window.dispatchEvent(new Event("favorites-ready"));
}
document.addEventListener("DOMContentLoaded",async()=>{
  const link=document.createElement("a");
  link.href="catalog.html?favorites=1"; link.id="fav-link";
  document.querySelector(".back-row")?.append(link);
  await window.MeraAuth?.ready;
  try {
    liked=new Set(window.MeraAuth?.user ? await MeraAuth.request("/api/favorites") : JSON.parse(localStorage.getItem("mera-guest-stars")||"[]"));
  } catch { liked=new Set(); }
  notifyLikes();
});
document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-like]");
  if(!b) return;
  b.disabled=true;
  try{
    await window.MeraAuth.ready;
    const id=+b.dataset.like,active=!liked.has(id);
    if(MeraAuth.user) await MeraAuth.request("/api/favorites/"+id+"?active="+active,{method:"PUT"});
    if(active) liked.add(id); else liked.delete(id);
    if(!MeraAuth.user) localStorage.setItem("mera-guest-stars",JSON.stringify([...liked]));
    notifyLikes();
  }catch{alert("Не получилось обновить избранное. Проверьте соединение.");}
  finally{ b.disabled=false; }
});
