const el=id=>document.getElementById(id);
const message=txt=>{el("admin-msg").textContent=txt};
const statuses=["Принят","Подтверждён","В пути","Доставлен","Отменён"];
const options=(values,selected)=>values.map(v=>`<option ${v===selected?"selected":""}>${v}</option>`).join("");
async function showFeedback(){
  el("orders-panel").hidden = el("goods-panel").hidden = true;
  el("feedback-panel").hidden = false;
  const list = el("feedback-list");
  list.replaceChildren();
  message("Загружаем обращения…");
  try {
    const rows = await MeraAuth.request("/api/admin/feedback");
    if (el("feedback-panel").hidden) return;
    message("Всего обращений: " + rows.length);
    for (const row of rows) {
      const card = document.createElement("article");
      card.className = "order-card";
      for (const value of [row.topic, row.created_at + " UTC", [row.name,row.phone,row.email].filter(Boolean).join(" · "), row.message]) {
        const line = document.createElement(card.childElementCount ? "p" : "h3");
        line.textContent = value;
        card.append(line);
      }
      list.append(card);
    }
  } catch (e) { message(e.message); }
}
async function showOrders(){
  el("feedback-panel").hidden = true;
  el("orders-panel").hidden=false;el("goods-panel").hidden=true;
  try {
    const orders=await MeraAuth.request("/api/admin/orders");
    el("orders-list").replaceChildren();
    message("Всего заказов: "+orders.length);
    for(const o of orders){
      const card=document.createElement("article");
      card.className="order-card";
      for(const text of ["№ "+o.number+" · "+formatPrice(o.total), [o.customer,o.phone,o.email].join(" · "),
        [o.address,o.delivery_date,"Этаж "+(o.floor||"—"),o.elevator?"Есть лифт":"Без лифта"].filter(Boolean).join(" · "),
        ...o.items.map(i=>i.name+" × "+i.quantity+" · "+formatPrice(i.quantity*i.price)),
        "Доставка "+formatPrice(o.delivery)+" · Подъём "+formatPrice(o.lifting||0)+" · Сборка "+formatPrice(o.assembly||0),o.comment]){
        if(!text)continue;
        const line=document.createElement(card.childElementCount?"p":"h3");line.textContent=text;card.append(line);
      }
      const status=document.createElement("select");
      status.className="field__input";status.setAttribute("aria-label","Статус заказа "+o.number);
      status.innerHTML=options(statuses,o.status);
      const result=document.createElement("span");result.role="status";
      status.onchange=async()=>{
        status.disabled=true;
        try{await MeraAuth.request("/api/admin/orders/"+o.id+"?value="+encodeURIComponent(status.value),{method:"PATCH"});o.status=status.value;result.textContent="Статус сохранён";}
        catch(e){status.value=o.status;result.textContent=e.message}
        finally{status.disabled=false}
      };
      card.append(status,result);el("orders-list").append(card);
    }
  } catch(e){message(e.message)}
}
const fields={name:"Название",price:"Цена, ₽",category:"Категория",image:"Иллюстрация",width:"Ширина, см",depth:"Глубина, см",height:"Высота, см",material:"Материал",color:"Цвет",country:"Страна",warranty:"Гарантия, мес.",description:"Описание"};
function editModel(){
  const item=findProductById(el("models").value)||{country:"Россия",warranty:12};
  const form=el("goods-form");form.replaceChildren();
  for(const [key,title] of Object.entries(fields)){
    const label=document.createElement("label");label.textContent=title;
    const control=document.createElement(["category","image"].includes(key)?"select":key==="description"?"textarea":"input");
    if(key==="category")for(const [id,name] of Object.entries(CATEGORY_NAMES))control.add(new Option(name,id));
    if(key==="image")for(const t of PRODUCTS.filter(t=>t.id<=28))control.add(new Option(t.name,t.image));
    if(["width","depth","height","price","warranty"].includes(key)){control.type="number";control.min=key==="warranty"?0:1}
    if(item[key]!=null)control.value=item[key];
    control.name=key;control.className="field__input";control.required=true;label.append(control);form.append(label);
  }
  const save=document.createElement("button");save.className="button";save.textContent=item.id?"Сохранить изменения":"Создать товар";
  const result=document.createElement("p");result.role="status";
  form.append(save,result);
  form.onsubmit=async e=>{
    e.preventDefault();save.disabled=true;
    try{
      const body=Object.fromEntries(new FormData(form));body.id=item.id;
      const r=await MeraAuth.request("/api/admin/products",{method:"POST",body:JSON.stringify(body)});
      PRODUCTS=await MeraAuth.request("/api/products");showGoods(r.id);message("Товар сохранён · № "+r.id);
    }catch(error){result.textContent=error.message}
    finally{save.disabled=false}
  };
}
function showGoods(id){
  el("feedback-panel").hidden = true;
  message("Моделей в каталоге: "+PRODUCTS.length);
  el("orders-panel").hidden=true;el("goods-panel").hidden=false;
  const picker=el("models");picker.replaceChildren(new Option("+ Новый товар",""));
  PRODUCTS.forEach(p=>picker.add(new Option(p.name,p.id)));
  picker.value=id||"";picker.onchange=editModel;editModel();
}
Promise.all([MeraAuth.ready,productsReady]).then(()=>{
  if(!MeraAuth.user?.admin){message("Войдите через кабинет с правами администратора.");return}
  el("feedback-tab").onclick=showFeedback;el("manage").hidden=false;el("orders-tab").onclick=showOrders;el("goods-tab").onclick=()=>showGoods();showOrders();
});
