productsReady.then((items) => {
  const list = document.getElementById("home-hits");
  if (!list) return;
  if (!items.length) {
    list.innerHTML = '<li class="notice notice--error">Не удалось загрузить товары. Проверьте соединение и обновите страницу.</li>';
    return;
  }
  list.innerHTML = items.slice(0, 6).map((item) => `<li>${renderProductCard(item)}</li>`).join("");
  refreshHearts();
});
