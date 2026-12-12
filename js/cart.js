// Страница корзины: вывод товаров, изменение количества, удаление, итоги.
const FREE_DELIVERY_FROM = 50000;
const DELIVERY_PRICE = 1990;

const cartBody = document.getElementById("cart-body");
const cartTable = document.getElementById("cart-table");
const cartEmpty = document.getElementById("cart-empty");

let refreshCurrency = null;

// товары из корзины вместе с количеством (неизвесные id пропускаем)
function getCartLines(cart) {
  const lines = [];
  Object.entries(cart).forEach(([id, quantity]) => {
    const product = findProductById(id);
    if (product) {
      lines.push({ product, quantity });
    }
  });
  return lines;
}

function calcTotals(lines) {
  let count = 0;
  let goods = 0;
  lines.forEach(({ product, quantity }) => {
    count += quantity;
    goods += product.price * quantity;
  });
  const delivery = goods >= FREE_DELIVERY_FROM || goods === 0 ? 0 : DELIVERY_PRICE;
  return { count, goods, delivery, total: goods + delivery };
}

function createRow({ product, quantity }) {
  const row = document.createElement("tr");
  row.innerHTML = `
    <td>
      <div class="cart-item">
        <img class="cart-item__image" src="${product.image}" alt="${escapeHtml(product.alt)}" width="80" height="60">
        <div>
          <a class="cart-item__name" href="product.html?id=${product.id}">${escapeHtml(product.name)}</a>
          <span class="cart-item__size">${formatSize(product)}</span>
        </div>
      </div>
    </td>
    <td data-label="Цена">${formatPrice(product.price)}</td>
    <td data-label="Количество">
      <div class="qty">
        <button type="button" class="qty__button" data-action="minus" aria-label="Уменьшить количество">−</button>
        <input class="field__input qty__input" type="number" min="1" max="${MAX_ITEM_QUANTITY}" value="${quantity}" aria-label="Количество: ${escapeHtml(product.name)}">
        <button type="button" class="qty__button" data-action="plus" aria-label="Увеличить количество">+</button>
      </div>
    </td>
    <td data-label="Сумма">${formatPrice(product.price * quantity)}</td>
    <td><button type="button" class="cart-remove" data-action="remove">Удалить</button></td>`;
  row.dataset.id = product.id;
  return row;
}

function renderSummary(totals) {
  document.getElementById("summary-count").textContent = `${totals.count} шт.`;
  document.getElementById("summary-goods").textContent = formatPrice(totals.goods);
  document.getElementById("summary-delivery").textContent =
    totals.delivery === 0 ? "бесплатно" : formatPrice(totals.delivery);
  document.getElementById("summary-total").textContent = formatPrice(totals.total);
}

function renderCart() {
  const lines = getCartLines(readCart());
  if (lines.length) receipt.hidden = true;
  cartBody.innerHTML = "";
  lines.forEach((line) => cartBody.appendChild(createRow(line)));

  const isEmpty = lines.length === 0;
  checkout.disabled = isEmpty;
  cartTable.hidden = isEmpty;
  cartEmpty.hidden = !isEmpty || !receipt.hidden;
  if (productsError) cartEmpty.textContent = "Не удалось загрузить каталог. Обновите страницу. Корзина сохранена.";

  renderSummary(calcTotals(lines));
  if (refreshCurrency) {
    refreshCurrency();
  }
}

function setQuantity(id, quantity) {
  const cart = readCart();
  // приводим к допустимому диапазону 1..20
  let value = Math.round(Number(quantity));
  if (!Number.isFinite(value) || value < 1) {
    value = 1;
  }
  if (value > MAX_ITEM_QUANTITY) {
    value = MAX_ITEM_QUANTITY;
  }
  cart[id] = value;
  saveCart(cart);
}

function removeFromCart(id) {
  const cart = readCart();
  delete cart[id];
  saveCart(cart);
}

cartBody.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) {
    return;
  }
  const row = button.closest("tr");
  const id = row.dataset.id;
  const current = readCart()[id] || 1;

  if (button.dataset.action === "minus") {
    setQuantity(id, current - 1);
  } else if (button.dataset.action === "plus") {
    setQuantity(id, current + 1);
  } else if (button.dataset.action === "remove") {
    removeFromCart(id);
  }
});

// change срабатывает когда пользователь закончил ввод (ушел с поля или нажал enter)
cartBody.addEventListener("change", (event) => {
  if (event.target.classList.contains("qty__input")) {
    setQuantity(event.target.closest("tr").dataset.id, event.target.value);
  }
});

Promise.all([productsReady, window.MeraAuth?.ready]).then(renderCart);
window.addEventListener("mera-cart-change", renderCart);
refreshCurrency = initCurrencyBox(document.getElementById("cart-currency"), () => {
  return calcTotals(getCartLines(readCart())).total;
});

const checkout = document.getElementById("checkout");
const dialog = document.getElementById("checkout-dialog");
const orderForm = document.getElementById("order-form");
const receipt = document.getElementById("receipt");
const orderError = document.getElementById("order-error");
const submitOrder = orderForm.querySelector('[type="submit"]');
let review;
let submitting = false;
function orderSnapshot() {
  const lines = getCartLines(readCart());
  return {
    items: lines.map(({ product, quantity }) => ({product_id: product.id, quantity})),
    subtotal: calcTotals(lines).goods
  };
}
checkout.addEventListener("click", async () => {
  await window.MeraAuth.ready;
  review = orderSnapshot();
  if (!review.items.length) return renderCart();
  const user = window.MeraAuth.user;
  let note = document.getElementById("guest-note");
  if (!note) {
    note = document.createElement("p");
    note.id = "guest-note";
    note.textContent = "Гостевой заказ. Сохраните номер после оформления. Для привязки зарегистрируйтесь с той же почтой в этом браузере в течение 7 дней.";
    orderForm.prepend(note);
  }
  note.hidden = !!user;
  if (user) {
    orderForm.elements.customer.value ||= user.name;
    orderForm.elements.email.value ||= user.email;
  }
  serviceTotal();
  orderError.textContent = "";
  dialog.showModal();
});
document.getElementById("close-checkout").onclick = () => { if (!submitting) dialog.close(); };
dialog.addEventListener("cancel", e => { if (submitting) e.preventDefault(); });
orderForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (submitting) return;
  const data = Object.fromEntries(new FormData(orderForm));
  if (!/^[+0-9 ()-]+$/.test(data.phone) || !/^[78][0-9]{10}$/.test(data.phone.replace(/\D/g,""))) {
    orderError.textContent = "Введите 11 цифр телефона, начиная с +7 или 8.";
    orderForm.elements.phone.focus();
    return;
  }
  if (data.customer.trim().length < 2 || data.address.trim().length < 5) {
    orderError.textContent = "Укажите имя и полный адрес доставки.";
    return;
  }
  submitting = submitOrder.disabled = true;
  orderError.textContent = "Оформляем заказ…";
  try {
    await cartPending;
    if (JSON.stringify(review) !== JSON.stringify(orderSnapshot())) throw Error("Корзина изменилась. Закройте форму и проверьте сумму.");
    const key = "mera-checkout-" + (window.MeraAuth.user?.id || "guest");
    data.elevator = orderForm.elements.elevator.checked;
    data.assembly = orderForm.elements.assembly.checked;
    data.floor = Number(data.floor);
    data.expected_total = serviceTotal();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({...review,...data})));
    const hash = Array.from(new Uint8Array(digest)).join("-");
    const last = JSON.parse(sessionStorage.getItem(key) || "null");
    const request_id = last?.hash === hash ? last.id : crypto.randomUUID();
    sessionStorage.setItem(key, JSON.stringify({hash,id:request_id}));
    const order = await window.MeraAuth.request("/api/orders", {
      method:"POST", body:JSON.stringify({...data,items:review.items,request_id})
    });
    sessionStorage.removeItem(key);
    dialog.close();
    orderForm.reset();
    if (JSON.stringify(review) === JSON.stringify(orderSnapshot())) {
      localStorage.removeItem(CART_STORAGE_KEY);
      updateCartCounter({});
      renderCart();
    }
    receipt.hidden = false;
    receipt.textContent = "Заказ № " + order.number + " принят. К оплате при получении — " + formatPrice(order.total) + ". Деньги не списывались.";
    cartEmpty.hidden = true;
    if (!MeraAuth.user) {
      const link = document.createElement("a");
      link.href = "account.html#register-form";
      link.textContent = "Зарегистрироваться";
      receipt.append(" Сохраните номер гостевого заказа. ", link,
        " с той же почтой в этом браузере можно в течение 7 дней, чтобы увидеть заказ в профиле.");
    }
    receipt.focus();
  } catch (error) {
    orderError.textContent = error instanceof TypeError ? "Нет связи с сервером. Повторите попытку с теми же данными." : error.message;
  } finally {
    submitting = submitOrder.disabled = false;
  }
});
function serviceTotal(){
  const fields=orderForm.elements;
  const { lifting: lift, assembly: build, total } = checkoutTotal({
    subtotal: review.subtotal, floor: Number(fields.floor.value), elevator: fields.elevator.checked,
    assembly: fields.assembly.checked, freeFrom: FREE_DELIVERY_FROM, deliveryPrice: DELIVERY_PRICE,
    lines: review.items.map(i => ({ price: findProductById(i.product_id).price, qty: i.quantity }))
  });
  document.querySelector("#extras").textContent="Подъём — "+formatPrice(lift)+" · Сборка — "+formatPrice(build);
  document.querySelector("#order-amount").textContent="При получении — "+formatPrice(total);
  return total;
}
const dateField=orderForm.elements.delivery_date;
function setDates(){
  const moscowDay=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Moscow"}).format(new Date());
  const day=n=>new Date(Date.parse(moscowDay)+86400000*n).toISOString().slice(0,10);
  dateField.min=day(1);dateField.max=day(30);
  if(!dateField.value||dateField.value<dateField.min) dateField.value=dateField.min;
}
checkout.addEventListener("click",setDates);
orderForm.addEventListener("input",()=>{if(review)serviceTotal()});
