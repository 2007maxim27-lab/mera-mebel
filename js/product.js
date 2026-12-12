// Страница товара: подстановка данных по id, покупка, курсы валют и проверка "поместится ли".
const SVG_NS = "http://www.w3.org/2000/svg";

function getProductIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const value = params.get("id");
  return /^[1-9][0-9]*$/.test(value) ? Number(value) : null;
}

function showNotFound() {
  const main = document.getElementById("product-page");
  main.innerHTML = `
    <div class="container section">
      <h1>Товар не найден</h1>
      <p class="notice notice--error">Такого товара нет в каталоге — возможно, ссылка устарела.</p>
      <p><a class="button" href="catalog.html">Перейти в каталог</a></p>
    </div>`;
  document.title = "Товар не найден — МЕРА";
}

// заполняем все элементы с data-field значениями из товара
function fillProduct(product) {
  const values = {
    name: product.name,
    category: CATEGORY_NAMES[product.category],
    price: formatPrice(product.price),
    description: product.description,
    width: product.width,
    depth: product.depth,
    height: product.height,
    material: product.material,
    color: product.color,
    country: product.country,
    warranty: product.warranty,
  };

  document.querySelectorAll("[data-field]").forEach((element) => {
    const field = element.dataset.field;
    if (field === "image") {
      element.src = product.image;
      element.alt = product.alt;
    } else {
      element.textContent = values[field];
    }
  });

  document.title = `${product.name} — МЕРА, магазин мебели`;
}

function checkQuantity(value) {
  const number = Number(value);
  if (value === "") return "Укажите количество";
  if (!Number.isInteger(number) || number < 1) return "Количество — целое число от 1";
  if (number > MAX_ITEM_QUANTITY) return `Не больше ${MAX_ITEM_QUANTITY} шт. за один заказ`;
  return "";
}

function initBuyForm(product) {
  const form = document.getElementById("buy-form");
  const quantityInput = document.getElementById("quantity");
  const status = document.getElementById("buy-status");

  // цена в валюте считается за выбранное количество
  const refreshCurrency = initCurrencyBox(document.getElementById("currency-box"), () => {
    const quantity = Number(quantityInput.value);
    return checkQuantity(quantityInput.value) ? product.price : product.price * quantity;
  });

  quantityInput.addEventListener("change", refreshCurrency);
  clearErrorsOnInput(form);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = "";
    const isValid = validateFields({ quantity: checkQuantity });
    if (!isValid) return;

    const quantity = Number(quantityInput.value);
    const added = await addToCart(product.id, quantity);
    status.textContent = added === quantity ? `Добавлено в корзину: ${added} шт.` : `Добавлено: ${added} шт. В корзине уже максимум — 20 шт.`;
  });
}

/* ----- Проверка комнаты ----- */
function checkRoomSize(min, max, label) {
  return (value) => {
    if (value === "") return `Укажите ${label}`;
    const number = Number(value);
    if (Number.isNaN(number)) return "Введите число";
    if (number < min || number > max) return `Допустимо от ${min} до ${max} см`;
    return "";
  };
}

// проем не обязательный, но если заполнено одно поле то нужно и второе
function checkDoorSize(min, max, otherId, label) {
  return (value) => {
    const otherValue = document.getElementById(otherId).value.trim();
    if (value === "" && otherValue === "") return "";
    if (value === "") return `Укажите ${label} проёма или очистите второе поле`;
    const number = Number(value);
    if (Number.isNaN(number)) return "Введите число";
    if (number < min || number > max) return `Допустимо от ${min} до ${max} см`;
    return "";
  };
}

// Проходит ли товар в дверь хотя бы одной гранью
function fitsThroughDoor(product, doorWidth, doorHeight) {
  const sizes = [product.width, product.depth, product.height];
  for (let i = 0; i < sizes.length; i++) {
    for (let j = 0; j < sizes.length; j++) {
      if (i !== j && sizes[i] <= doorWidth && sizes[j] <= doorHeight) {
        return true;
      }
    }
  }
  return false;
}

function createSvgElement(tag, attributes) {
  const element = document.createElementNS(SVG_NS, tag);
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
  return element;
}

// план комнаты сверху, все размеры в сантиметрах
function drawRoomPlan(room, itemWidth, itemDepth, fits) {
  const padding = Math.max(room.length, room.width) * 0.08;
  const fontSize = Math.max(room.length, room.width) * 0.045;
  const totalWidth = Math.max(room.length, itemWidth) + padding * 2;
  const totalHeight = Math.max(room.width, itemDepth) + padding * 2 + fontSize * 1.5;

  const svg = createSvgElement("svg", {
    class: "room-plan",
    viewBox: `0 0 ${totalWidth} ${totalHeight}`,
    role: "img",
    "aria-label": `План комнаты ${room.length} на ${room.width} см с товаром ${itemWidth} на ${itemDepth} см`,
  });

  svg.append(createSvgElement("rect", {
    class: "room-plan__room",
    x: padding,
    y: padding,
    width: room.length,
    height: room.width,
    "stroke-width": 3,
    "vector-effect": "non-scaling-stroke",
  }));

  svg.append(createSvgElement("rect", {
    class: fits ? "room-plan__item" : "room-plan__item room-plan__item--fail",
    x: padding,
    y: padding,
    width: itemWidth,
    height: itemDepth,
    "stroke-width": 2,
    "vector-effect": "non-scaling-stroke",
  }));

  const roomLabel = createSvgElement("text", {
    class: "room-plan__label",
    x: padding,
    y: totalHeight - fontSize * 0.5,
    "font-size": fontSize,
  });
  roomLabel.textContent = `Комната ${room.length} × ${room.width} см`;
  svg.append(roomLabel);

  const itemLabel = createSvgElement("text", {
    class: "room-plan__label",
    x: padding + fontSize * 0.4,
    y: padding + fontSize * 1.2,
    "font-size": fontSize * 0.85,
  });
  itemLabel.textContent = `${itemWidth} × ${itemDepth}`;
  svg.append(itemLabel);

  return svg;
}

function showRoomResult(product, room, door) {
  const result = document.getElementById("room-result");

  const straight = product.width <= room.length && product.depth <= room.width;
  const rotated = product.width <= room.width && product.depth <= room.length;
  const floorOk = straight || rotated;
  const heightOk = product.height <= room.height;
  const doorOk = door ? fitsThroughDoor(product, door.width, door.height) : true;
  const allOk = floorOk && heightOk && doorOk;

  // если прямо не встает а повернутым встает - рисуем повернутым
  const itemWidth = !straight && rotated ? product.depth : product.width;
  const itemDepth = !straight && rotated ? product.width : product.depth;

  const occupied = ((product.width * product.depth) / (room.length * room.width)) * 100;

  const checks = [
    {
      ok: floorOk,
      text: floorOk
        ? `По площади пола встаёт${rotated && !straight ? " (если повернуть)" : ""}`
        : `По полу не встаёт: нужно ${product.width} × ${product.depth} см`,
    },
    {
      ok: heightOk,
      text: heightOk
        ? `По высоте запас ${room.height - product.height} см`
        : `Выше потолка на ${product.height - room.height} см`,
    },
  ];
  if (door) {
    checks.push({
      ok: doorOk,
      text: doorOk ? "Пройдёт в дверной проём" : "Не пройдёт в дверь в собранном виде",
    });
  }

  const listItems = checks
    .map((check) => `<li class="room-result__item room-result__item--${check.ok ? "ok" : "fail"}">${check.text}</li>`)
    .join("");

  result.innerHTML = `
    <p class="notice ${allOk ? "notice--success" : "notice--error"} room-result__verdict">
      ${allOk ? `${escapeHtml(product.name)} поместится в вашу комнату.` : `${escapeHtml(product.name)} не поместится, посмотрите что мешает.`}
    </p>
    <ul class="room-result__list">${listItems}</ul>
    <p>Займёт примерно ${occupied.toLocaleString("ru-RU", { maximumFractionDigits: 1 })}% площади пола.</p>`;

  result.append(drawRoomPlan(room, itemWidth, itemDepth, floorOk));
}

function initRoomForm(product) {
  const form = document.getElementById("room-form");
  clearErrorsOnInput(form);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const isValid = validateFields({
      "room-length": checkRoomSize(50, 2000, "длину комнаты"),
      "room-width": checkRoomSize(50, 2000, "ширину комнаты"),
      "room-height": checkRoomSize(200, 500, "высоту потолка"),
      "door-width": checkDoorSize(50, 300, "door-height", "ширину"),
      "door-height": checkDoorSize(150, 300, "door-width", "высоту"),
    });
    if (!isValid) return;

    const room = {
      length: Number(form.roomLength.value),
      width: Number(form.roomWidth.value),
      height: Number(form.roomHeight.value),
    };
    const door = form.doorWidth.value.trim()
      ? { width: Number(form.doorWidth.value), height: Number(form.doorHeight.value) }
      : null;

    showRoomResult(product, room, door);
  });

  form.addEventListener("reset", () => {
    form.querySelectorAll(".field__input").forEach(clearFieldError);
  });
}

productsReady.then(() => {
  const currentProduct = findProductById(getProductIdFromUrl());
  if (currentProduct) {
    fillProduct(currentProduct);
    gallery(currentProduct);
    initBuyForm(currentProduct);
    initRoomForm(currentProduct);
    window.initMeraPlanner?.(document.getElementById("product-planner"), currentProduct.id);
  } else if (productsError) {
    document.getElementById("product-page").innerHTML = '<div class="container section"><h1>Каталог временно недоступен</h1><p>Не удалось получить данные с сервера. Обновите страницу после восстановления соединения.</p></div>';
  } else { showNotFound(); }
});
function gallery(p){
  const photo=document.querySelector(".product__image"), nav=document.querySelector(".gallery-nav"), zoom=document.querySelector("#zoom");
  const tile=p.id<=28?p.id:PRODUCTS.find(t=>t.id<=28&&t.image===p.image)?.id;
  const pictures=[[p.image,"Основное фото"]];
  if(tile) pictures.push(["img/gallery/"+tile+".jpg","Вариант интерьера"]);
  pictures.forEach(([src,label],i)=>{
    const b=document.createElement("button");
    b.type="button"; b.title=label;
    const thumb=new Image();thumb.src=src;thumb.alt=label;
    b.append(thumb);
    b.setAttribute("aria-pressed",String(!i));
    b.onclick=()=>{
      nav.querySelectorAll("button").forEach(n=>n.setAttribute("aria-pressed",String(b===n)));
      photo.src=src; photo.alt=p.name+" · "+label;
    };
    nav.append(b);
  });
  const like=document.createElement("button");like.type="button";like.className="heart";like.dataset.like=p.id;
  nav.append(like);refreshHearts();
  photo.tabIndex=0;photo.setAttribute("role","button");photo.title="Увеличить";
  photo.onclick=()=>{zoom.querySelector("img").src=photo.src;zoom.showModal()};
  photo.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();photo.click()}};
  zoom.onclick=()=>zoom.close();
}
