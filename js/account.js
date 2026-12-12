const authPanel = document.getElementById("auth-panel");
const profilePanel = document.getElementById("profile-panel");
const formMessage = document.getElementById("account-message");
async function renderAccount() {
  await window.MeraAuth.ready;
  const user = window.MeraAuth.user;
  authPanel.hidden = !!user;
  profilePanel.hidden = !user;
  if (!user) return;
  document.getElementById("admin-link").hidden = !user.admin;
  renderOrders();
  document.getElementById("profile-name").textContent = user.name;
  document.getElementById("profile-email").textContent = user.email;
  const plans = document.getElementById("saved-plans");
  plans.innerHTML = '<li>Загружаем сохранённые планы…</li>';
  try {
    const items = await window.MeraAuth.request("/api/plans");
    plans.innerHTML = items.length ? items.map((p) => `<li class="saved-plan">
      <a href="planner.html?plan=${p.id}">${escapeHtml(p.name)}</a>
      <span>${p.room_width} × ${p.room_length} см</span>
      <button class="button button--small button--secondary" data-delete-plan="${p.id}" type="button">Удалить</button></li>`).join("") : "<li>Пока нет сохранённых проектов. Создайте первый в конструкторе.</li>";
  } catch (error) {
    plans.textContent = `Не получилось загрузить планы: ${error.message}`;
  }
}
for (const action of ["register", "login"]) {
  const form = document.getElementById(`${action}-form`);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    formMessage.textContent = "";
    const name = action === "register" ? form.querySelector('[name="name"]').value.trim() : null;
    const email = form.querySelector('[name="email"]').value.trim();
    const password = form.querySelector('[name="password"]').value;
    if (name !== null && name.length < 2) { formMessage.textContent = "Имя: минимум 2 символа"; return; }
    if (!password.trim()) { formMessage.textContent = "Пароль не может состоять из пробелов"; return; }
    if (action === "register" && password.length < 10) { formMessage.textContent = "Пароль: минимум 10 символов"; return; }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await window.MeraAuth.login(name === null ? { email, password } : { name, email, password }, action);
      form.reset();
      await renderAccount();
    } catch (error) { formMessage.textContent = error.message; }
    finally { button.disabled = false; }
  });
}
document.getElementById("logout-button").addEventListener("click", async () => {
  try { await window.MeraAuth.logout(); }
  catch (error) { alert(`Ошибка выхода: ${error.message}`); }
});
document.getElementById("saved-plans").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-delete-plan]");
  if (!button) return;
  try {
    await window.MeraAuth.request(`/api/plans/${button.dataset.deletePlan}`, { method: "DELETE" });
    await renderAccount();
  } catch (error) { document.getElementById("profile-status").textContent = error.message; }
});
renderAccount();
async function renderOrders() {
  const target = document.getElementById("order-history");
  target.textContent = "Загружаем заказы…";
  try {
    const orders = await window.MeraAuth.request("/api/orders");
    target.textContent = orders.length ? "" : "В этом профиле ещё нет заказов.";
    for (const order of orders) {
      const entry = document.createElement("details");
      const title = document.createElement("summary");
      const date = new Date(order.created_at.replace(" ","T")+"Z").toLocaleDateString("ru-RU");
      title.textContent = "№ " + order.number + " · " + date + " · " + formatPrice(order.total);
      title.textContent += " · " + order.status;
      entry.append(title);
      const rows = order.items.map(i => i.name + " — " + i.quantity + " × " + formatPrice(i.price));
      if (order.delivery_date) rows.push("Дата доставки — " + order.delivery_date.split("-").reverse().join("."), "Подъём — " + formatPrice(order.lifting) + " · Сборка — " + formatPrice(order.assembly));
      rows.push("Доставка — " + (order.delivery ? formatPrice(order.delivery) : "бесплатно"), order.status + " · Оплата при получении");
      rows.forEach(text => {
        const line = document.createElement("p");
        line.textContent = text;
        entry.append(line);
      });
      if (order.status === "Принят") {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "button button--secondary";
        cancel.textContent = "Отменить заказ";
        cancel.onclick = async () => {
          if (!confirm("Отменить заказ № " + order.number + "?")) return;
          cancel.disabled = true;
          try {
            await MeraAuth.request("/api/orders/" + encodeURIComponent(order.number) + "/cancel", {method:"POST"});
          } catch (error) { alert(error.message); }
          await renderOrders();
        };
        entry.append(cancel);
      }
      target.append(entry);
    }
  } catch { target.textContent = "Не удалось загрузить заказы. Обновите страницу."; }
}

document.getElementById("password-form").onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const msg = document.getElementById("password-message");
  const {current_password, new_password, repeat} = Object.fromEntries(new FormData(form));
  if (!new_password.trim()) { msg.textContent = "Пароль не может состоять из пробелов"; return; }
  if (new_password !== repeat) { msg.textContent = "Новые пароли не совпадают"; return; }
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await cartPending;
    await MeraAuth.request("/api/auth/password", {method:"POST", body:JSON.stringify({current_password,new_password})});
    form.reset();
    clearLocalAccount();
    location.replace("account.html?changed=1");
  } catch (error) { msg.textContent = error.message; }
  finally { button.disabled = false; }
};
if (new URLSearchParams(location.search).has("changed")) {
  formMessage.textContent = "Пароль изменён. Все сеансы завершены. Войдите с новым паролем.";
  history.replaceState(null,"","account.html");
}
