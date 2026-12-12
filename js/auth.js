// Сессионная cookie только HttpOnly; CSRF-токен передаётся в заголовке изменяющих запросов.
window.MeraAuth = { user: null, csrf: null, ready: null, request: null };
async function apiRequest(url, options = {}) {
  const headers = { Accept: "application/json", ...options.headers };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (window.MeraAuth.csrf && options.method && !["GET", "HEAD"].includes(options.method.toUpperCase())) {
    headers["X-CSRF-Token"] = window.MeraAuth.csrf;
  }
  const response = await fetch(url, { ...options, credentials: "same-origin", headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    let message = Array.isArray(payload.detail) ? payload.detail.map((i) => i.msg).join("; ") : payload.detail;
    throw new Error(typeof message === "string" ? message : `HTTP ${response.status}`);
  }
  return payload;
}
window.MeraAuth.request = apiRequest;
async function updateIdentity(data, mergeGuest = false) {
  const guestCart = readCart();
  window.MeraAuth.user = data.user;
  window.MeraAuth.csrf = data.csrf_token;
  const stored = await apiRequest("/api/cart");
  const cart = { ...stored };
  if (mergeGuest) {
    Object.entries(guestCart).forEach(([id, qty]) => {
      cart[id] = Math.min(MAX_ITEM_QUANTITY, (Number(cart[id]) || 0) + Number(qty));
    });
    await apiRequest("/api/cart", { method: "PUT", body: JSON.stringify({ items: Object.entries(cart).map(([id, qty]) => ({ product_id: Number(id), quantity: qty })) }) });
  }
  CART_STORAGE_KEY = "mera-user-cart-" + data.user.id;
  if (mergeGuest) localStorage.removeItem(GUEST_CART);
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  updateCartCounter(cart);
  window.dispatchEvent(new Event("mera-cart-change"));
  document.querySelectorAll("[data-account-label]").forEach((el) => { el.textContent = data.user.name; });
}
window.MeraAuth.ready = (async () => {
  try {
    const data = await apiRequest("/api/auth/me");
    await updateIdentity(data);
  } catch (error) {
    window.MeraAuth.user = null;
    window.MeraAuth.csrf = null;
  }
})();
window.MeraAuth.login = async (payload, action) => {
  const data = await apiRequest(`/api/auth/${action}`, { method: "POST", body: JSON.stringify(payload) });
  await updateIdentity(data, true);
  localStorage.setItem("mera-auth-change",crypto.randomUUID());
};
window.MeraAuth.logout = async () => {
  await cartPending;
  await apiRequest("/api/auth/logout", { method: "POST" });
  clearLocalAccount();
  location.href = "account.html";
};
function clearLocalAccount() {
  window.MeraAuth.user = null;
  window.MeraAuth.csrf = null;
  localStorage.removeItem(CART_STORAGE_KEY);
  localStorage.removeItem(GUEST_CART);
  CART_STORAGE_KEY = GUEST_CART;
  localStorage.setItem("mera-auth-change",crypto.randomUUID());
  updateCartCounter();
}
