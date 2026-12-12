/* Grid-based room planner: 1 square = 25 cm. Top-down plan, not a 3D simulator. */
(function () {
  const CELL = 25;
  const drafts = (name) => `mera-plan-draft-${name}`;
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const nameOf = (id) => findProductById(id)?.name || "Предмет";
  function footprints(item) {
    const p = findProductById(item.product_id);
    if (!p) return { w: 0, h: 0 };
    return { w: Math.ceil((item.rotated ? p.depth : p.width) / CELL),
             h: Math.ceil((item.rotated ? p.width : p.depth) / CELL) };
  }
  function fits(items, candidate, room, ignoreIndex = -1) {
    const { w, h } = footprints(candidate);
    if (!w || !h || candidate.x < 0 || candidate.y < 0 ||
        candidate.x + w > Math.floor(room.width / CELL) ||
        candidate.y + h > Math.floor(room.length / CELL)) return false;
    const p = findProductById(candidate.product_id);
    if (p.height > room.height) return false;
    const blocked = openingCells(room);
    if (blocked.size && footprintCells(candidate, p).some(key => blocked.has(key))) return false;
    return items.every((existing, index) => {
      if (index === ignoreIndex) return true;
      const b = footprints(existing);
      return candidate.x + w <= existing.x || existing.x + b.w <= candidate.x ||
             candidate.y + h <= existing.y || existing.y + b.h <= candidate.y;
    });
  }


  // Scalable top-down furniture, drawn within the real grid footprint.
  const angle = item => (item.rotated ? 90 : 0) + (item.reversed ? 180 : 0);
  function furnitureSvg(p, item) {
    const tiles = [0,1,2,3,4,5,6,7,8,9,10,11,12,1,5,8,13,14,15,16,6,7,5,8,8,10,9,12,11];
    const tint = {20:"sepia(.85) brightness(.7)",23:"sepia(.35) hue-rotate(45deg)",24:"saturate(.2) brightness(1.08)",25:"sepia(.8) brightness(.62)",26:"brightness(1.18)",27:"sepia(.6) brightness(1.35)"}[p.id] || "none";
    return `<svg class="planner-piece__art" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><image href="img/plan/${tiles[p.id] || tiles[PRODUCTS.find(t=>t.image===p.image)?.id] || 5}.jpg" width="100" height="100" preserveAspectRatio="none" transform="rotate(${angle(item)} 50 50)" style="filter:${tint}"/></svg>`;
  }
  window.initMeraPlanner = async function (root, initialProductId = null) {
    if (!root || root.dataset.initialized === "true") return;
    root.dataset.initialized = "true";
    await window.MeraAuth.ready;
    const owner = window.MeraAuth.user?.id;
    const hostName = (owner ? "user-" + owner + "-" : "") + (initialProductId ? `product-${initialProductId}` : "studio");
    const board = root.querySelector("[data-plan-board]");
    const picker = root.querySelector("[data-plan-product]");
    const status = root.querySelector("[data-plan-status]");
    const lines = root.querySelector("[data-plan-items]");
    const nameField = root.querySelector("[data-plan-name]");
    let room = { width: 500, length: 400, height: 270 };
    let items = [];
    let selected = -1;
    let dragging = null;
    let saveTimeout = null;
    const statusText = (message, failed = false) => {
      status.textContent = message;
      status.classList.toggle("planner-error", failed);
    };
    const draft = localStorage.getItem(drafts(hostName));
    if (draft) {
      try {
        const data = JSON.parse(draft);
        if (data?.room && Array.isArray(data.items)) {
          room = data.room;
          items = data.items.filter((item) => findProductById(item.product_id));
        }
      } catch { /* ignore damaged local drafts */ }
    }
    picker.innerHTML = PRODUCTS.map((p) => `<option value="${p.id}">${escapeHtml(p.name)} · ${p.width}×${p.depth} см</option>`).join("");
    const preview = document.createElement("img");
    preview.className = "plan-preview";
    picker.after(preview);
    const showModel = () => {
      const p = findProductById(picker.value);
      if (p) { preview.src = p.image; preview.alt = p.alt; }
    };
    picker.addEventListener("change", showModel);
    const fromUrl = Number(new URLSearchParams(location.search).get("product"));
    if (fromUrl && findProductById(fromUrl)) picker.value = fromUrl;
    else if (initialProductId) picker.value = initialProductId;
    showModel();
    if (initialProductId && !items.some((item) => item.product_id === initialProductId)) {
      const candidate = { product_id: initialProductId, x: 0, y: 0, rotated: false };
      if (fits(items, candidate, room)) items.push(candidate);
    }
    const updateForm = () => {
      root.querySelector("[data-room-width]").value = room.width;
      root.querySelector("[data-room-length]").value = room.length;
      root.querySelector("[data-room-height]").value = room.height;
    };
    const draftInfo = root.querySelector("[data-draft-info]");
    const note = text => { if (draftInfo) draftInfo.textContent = text; };
    let snapshot = null;
    const fingerprint = () => JSON.stringify([room, items, nameField.value.trim()]);
    function indicate() {
      note(snapshot === fingerprint() ? "Эта версия сохранена в профиле." :
        owner ? "Черновик на этом устройстве. Сохраните копию, чтобы открыть её на другом устройстве." :
        "Гостевой черновик. В профиле он не появится автоматически.");
    }
    nameField.addEventListener("input", indicate);
    function persist() {
      indicate();
      clearTimeout(saveTimeout);
      saveTimeout = setTimeout(() => {
        try { localStorage.setItem(drafts(hostName), JSON.stringify({ room, items })); } catch {}
      }, 150);
    }
    window.addEventListener("pagehide", () => {
      clearTimeout(saveTimeout);
      try { localStorage.setItem(drafts(hostName), JSON.stringify({ room, items })); } catch {}
    });
    const tools=document.createElement("div");
    tools.className="studio-tools";
    tools.innerHTML=`
      <div class="studio-row"><label>Пол <select data-s="finish"><option value="oak">Светлый дуб</option><option value="walnut">Орех</option><option value="stone">Камень</option></select></label>
      <button type="button" data-s="undo">↶ Отменить</button><button type="button" data-s="export">Скачать PNG</button></div>
      <details><summary>Двери и окна</summary><div class="studio-row">
      <label>Проём<select data-s="kind"><option value="door">Дверь</option><option value="window">Окно</option></select></label>
      <label>Стена<select data-s="wall"><option value="top">Сверху</option><option value="right">Справа</option><option value="bottom">Снизу</option><option value="left">Слева</option></select></label>
      <label>Отступ, см<input data-s="offset" type="number" min="0" value="25"></label>
      <label>Ширина, см<input data-s="width" type="number" min="50" max="300" value="90"></label>
      <button data-s="add" type="button">Добавить проём</button></div>
      <p>Отступ от левого или верхнего угла. Проёмы отмечены на стенах, зона открывания не рассчитывается.</p>
      <p>Штриховка отмечает клетки проёмов. Оставьте их свободными.</p><div data-s="list"></div></details>`;
    board.before(tools);
    const get=k=>tools.querySelector('[data-s="'+k+'"]');
    const stack=[];
    let current="";
    const state=()=>JSON.stringify({room,items});
    const span=(op,r)=>["top","bottom"].includes(op.wall)?r.width:r.length;
    const colors={oak:"#f4e5d0",stone:"#dae0e3",walnut:"#ae8264"};
    function decor(){
      room.interior??={finish:"oak",openings:[]};
      const snapshot=state();
      if(current&&current!==snapshot){stack.push(current);if(stack.length>50)stack.shift()}
      current=snapshot;
      get("undo").disabled=!stack.length;
      const {finish,openings}=room.interior;
      get("finish").value=finish;
      board.style.backgroundColor=colors[finish];
      board.dataset.finish=finish;
      get("list").replaceChildren();
      openings.forEach((op,i)=>{
        const mark=document.createElement("span"),horizontal=["top","bottom"].includes(op.wall);
        mark.className="opening "+op.kind;
        mark.style[op.wall]="0";
        mark.style[horizontal?"width":"height"]=100*op.width/span(op,room)+"%";
        mark.style[horizontal?"height":"width"]="9px";
        mark.style[horizontal?"left":"top"]=100*op.offset/span(op,room)+"%";
        const del=document.createElement("button");
        del.type="button";
        del.textContent=mark.title=(op.kind==="door"?"Дверь":"Окно")+" · "+({left:"слева",right:"справа",top:"сверху",bottom:"снизу"})[op.wall]+" · "+op.width+" см ×";
        del.onclick=()=>{openings.splice(i,1);render()};
        get("list").append(del);board.append(mark);
      });
    }
    get("add").onclick=()=>{
      const op={kind:get("kind").value,wall:get("wall").value,width:get("width").valueAsNumber,offset:get("offset").valueAsNumber};
      const list=room.interior.openings;
      if(!Number.isInteger(op.width)||!Number.isInteger(op.offset)||op.width<50||op.width>300||op.offset<0||op.offset+op.width>span(op,room)||list.length>=20||list.some(o=>o.wall===op.wall&&op.offset<o.offset+o.width&&o.offset<op.offset+op.width)){
        statusText("Проверьте размеры и отступ. Проёмы должны помещаться на стене без пересечений.",true);return;
      }
      const proposed = openingCells({ ...room, interior: { openings: [op] } });
      if (items.some(item => footprintCells(item, findProductById(item.product_id)).some(k => proposed.has(k)))) {
        return statusText("Проём перекрыт мебелью. Сначала передвиньте предмет.", true);
      }
      list.push(op);render();statusText("Проём добавлен.");
    };
    get("finish").onchange=e=>{room.interior.finish=e.target.value;render()};
    get("undo").onclick=()=>{
      if(!stack.length)return;
      current=stack.pop();({room,items}=JSON.parse(current));selected=-1;updateForm();render();statusText("Изменение отменено.");
    };
    get("export").onclick=async()=>{
      const canvas=document.createElement("canvas");
      const scale=1500/Math.max(room.width,room.length);
      const w=canvas.width=Math.round(room.width*scale),h=Math.round(room.length*scale);
      canvas.height=h+65;
      const ctx=canvas.getContext("2d");
      ctx.fillStyle=colors[room.interior.finish];ctx.fillRect(0,0,w,h);
      const cols=Math.floor(room.width/25),rows=Math.floor(room.length/25);
      ctx.fillStyle="#49351c28";
      for(let x=0;x<cols;x++)ctx.fillRect(x*w/cols,0,1,h);
      for(let y=0;y<rows;y++)ctx.fillRect(0,y*h/rows,w,1);
      try{
        for(const piece of board.querySelectorAll(".planner-piece")){
          const item=items[Number(piece.dataset.index)],b=footprints(item);
          const img=new Image(),node=piece.querySelector("image");
          img.src=node.getAttribute("href");await img.decode();
          ctx.save();ctx.globalCompositeOperation="multiply";
          ctx.translate((item.x+b.w/2)*w/cols,(item.y+b.h/2)*h/rows);
          ctx.rotate(angle(item)*Math.PI/180);ctx.filter=node.style.filter;
          const dx=item.rotated?b.h*h/rows:b.w*w/cols,dy=item.rotated?b.w*w/cols:b.h*h/rows;
          ctx.drawImage(img,-dx/2,-dy/2,dx,dy);ctx.restore();
        }
        ctx.lineWidth=12;ctx.strokeStyle="#234334";ctx.strokeRect(0,0,w,h);
        for(const op of room.interior.openings){
          const hor=["top","bottom"].includes(op.wall);
          ctx.fillStyle=op.kind==="door"?"#a65022":"#3285ad";
          ctx.fillRect(hor?op.offset*scale:op.wall==="left"?0:w-16,hor?op.wall==="top"?0:h-16:op.offset*scale,hor?op.width*scale:16,hor?16:op.width*scale);
        }
        ctx.fillStyle="#fff";ctx.fillRect(0,h,w,65);ctx.fillStyle="#183a2b";ctx.font="bold 24px Arial";
        ctx.fillText("МЕРА   /   "+room.width+" × "+room.length+" см   ·   Коричневый — дверь, синий — окно",12,h+41,w-24);
        const a=document.createElement("a");a.download="MERA-plan.png";a.href=canvas.toDataURL();a.click();
      }catch{statusText("Не удалось экспортировать план. Проверьте загрузку изображений.",true)}
    };
    function render(shouldFocus = false) {
      const cols = Math.floor(room.width / CELL), rows = Math.floor(room.length / CELL);
      board.style.setProperty("--plan-cols", cols);
      board.style.setProperty("--plan-rows", rows);
      board.style.aspectRatio = `${cols} / ${rows}`;
      board.innerHTML = "";
      decor();
      const used = new Set(items.flatMap(it => footprintCells(it, findProductById(it.product_id))));
      for (const key of openingCells(room)) {
        const [x,y] = key.split(",").map(Number);
        const cell = document.createElement("span");
        cell.className = "reserved-cell" + (used.has(key) ? " conflict" : "");
        cell.style.cssText = "left:"+100*x/cols+"%;top:"+100*y/rows+"%;width:"+100/cols+"%;height:"+100/rows+"%";
        cell.setAttribute("aria-hidden","true");
        board.append(cell);
      }
      const wall = document.createElement("span");
      wall.className = "planner-wall-label";
      wall.textContent = `${room.width} × ${room.length} см · 1 клетка = 25 см`;
      board.append(wall);
      items.forEach((item, index) => {
        const product = findProductById(item.product_id);
        if (!product) return;
        const { w, h } = footprints(item);
        const div = document.createElement("button");
        div.type = "button";
        div.className = `planner-piece planner-piece--${product.category}${index === selected ? " is-selected" : ""}`;
        div.dataset.index = index;
        div.style.left = `${item.x / cols * 100}%`;
        div.style.top = `${item.y / rows * 100}%`;
        div.style.width = `${w / cols * 100}%`;
        div.style.height = `${h / rows * 100}%`;
        div.title = `${product.name}: ${product.width} × ${product.depth} см. Перетащите или используйте стрелки.`;
        div.setAttribute("aria-label", div.title);
        div.innerHTML = furnitureSvg(product, item);
        board.append(div);
      });
      lines.innerHTML = items.length ? items.map((item, i) => {
        const p = findProductById(item.product_id);
        return `<li><button type="button" class="planner-list-item${i === selected ? " is-selected" : ""}" data-select-plan="${i}">${escapeHtml(p.name)} · ${p.width}×${p.depth} см · ${angle(item)}°</button></li>`;
      }).join("") : "<li>Комната пуста. Выберите мебель и нажмите «Добавить».</li>";
      root.querySelector("[data-plan-count]").textContent = `${items.length} ${items.length % 10 === 1 && items.length % 100 !== 11 ? "предмет" : [2, 3, 4].includes(items.length % 10) && ![12, 13, 14].includes(items.length % 100) ? "предмета" : "предметов"}`;
      if (shouldFocus && selected >= 0) {
        board.querySelector(`.planner-piece[data-index="${selected}"]`)?.focus({ preventScroll: true });
      }
      persist();
    }
    function addSelectedProduct() {
      const product_id = Number(picker.value);
      if (items.length >= 50) { statusText("Не более 50 предметов на плане", true); return; }
      for (const rotated of [false, true]) {
        for (let y = 0; y < Math.floor(room.length / CELL); y++) {
          for (let x = 0; x < Math.floor(room.width / CELL); x++) {
            const candidate = { product_id, x, y, rotated };
            if (fits(items, candidate, room)) {
              items.push(candidate);
              selected = items.length - 1;
              render();
              statusText(`${nameOf(product_id)} размещён. Перетащите его по сетке.`);
              return;
            }
          }
        }
      }
      statusText("Нет места: предмет слишком большой или пересекается с мебелью или проёмом.", true);
    }
    function tryChange(candidate) {
      if (selected < 0) return;
      if (fits(items, candidate, room, selected)) {
        items[selected] = candidate;
        render(true);
        statusText("Положение обновлено. Пересечения проверены.");
      } else statusText("Нельзя разместить: выходит за стены, выше потолка или пересекается с мебелью или проёмом.", true);
    }
    root.querySelector("[data-plan-add]").addEventListener("click", addSelectedProduct);
    function turn(delta) {
      if (selected < 0) return statusText("Сначала выберите предмет на плане.", true);
      const item = items[selected];
      const degrees = (angle(item) + delta + 360) % 360;
      const next = { ...item, rotated: degrees % 180 !== 0, reversed: degrees >= 180 };
      const { w, h } = footprints(next);
      next.x = Math.min(item.x, Math.floor(room.width / CELL) - w);
      next.y = Math.min(item.y, Math.floor(room.length / CELL) - h);
      tryChange(next);
      if (items[selected] === next) statusText(nameOf(item.product_id) + " · " + degrees + "°");
    }
    const right = root.querySelector("[data-plan-rotate]");
    const left = right.cloneNode(false);
    left.removeAttribute("data-plan-rotate");
    left.textContent = "↶ Влево";
    right.textContent = "↷ Вправо";
    right.before(left);
    right.addEventListener("click", () => turn(90));
    left.addEventListener("click", () => turn(-90));
    root.querySelector("[data-plan-remove]").addEventListener("click", () => {
      if (selected < 0) return;
      items.splice(selected, 1); selected = -1; render(); statusText("Предмет удалён.");
    });
    root.querySelector("[data-plan-clear]").addEventListener("click", () => {
      items = []; room.interior.openings=[]; selected = -1; render(); statusText("План очищен.");
    });
    root.querySelector("[data-plan-room]").addEventListener("submit", (event) => {
      event.preventDefault();
      const width = Number(root.querySelector("[data-room-width]").value);
      const length = Number(root.querySelector("[data-room-length]").value);
      const height = Number(root.querySelector("[data-room-height]").value);
      if (![width, length, height].every(Number.isInteger) || width < 150 || width > 1200 || length < 150 || length > 1200 || height < 200 || height > 500) {
        statusText("Размеры комнаты: длина и ширина от 150 до 1200 см, высота 200–500 см.", true); return;
      }
      const next = { width, length, height, interior:room.interior };
      if(room.interior.openings.some(o=>o.offset+o.width>span(o,next)))return statusText("Проём выходит за границы комнаты",true);
      if (items.some((it, i) => !fits(items, it, next, i))) {
        statusText("В новых размерах не помещается существующая мебель. Удалите или переместите её.", true); return;
      }
      room = next; render(); statusText("Размеры комнаты изменены.");
    });
    board.addEventListener("pointerdown", (event) => {
      const element = event.target.closest(".planner-piece");
      if (!element) return;
      selected = Number(element.dataset.index);
      const pieceRect = element.getBoundingClientRect();
      dragging = { pointerId: event.pointerId, offsetX: (event.clientX - pieceRect.left) / pieceRect.width, offsetY: (event.clientY - pieceRect.top) / pieceRect.height };
      element.setPointerCapture(event.pointerId);
      renderSelectionOnly();
      element.focus({preventScroll:true});
      event.preventDefault();
    });
    function renderSelectionOnly() {
      board.querySelectorAll(".planner-piece").forEach((el) => {
        el.classList.toggle("is-selected", Number(el.dataset.index) === selected);
      });
      lines.querySelectorAll("[data-select-plan]").forEach((el) => el.classList.toggle("is-selected", Number(el.dataset.selectPlan) === selected));
    }
    function movePointer(event) {
      if (!dragging || dragging.pointerId !== event.pointerId || selected < 0) return;
      const rect = board.getBoundingClientRect();
      const cols = Math.floor(room.width / CELL), rows = Math.floor(room.length / CELL);
      const { w, h } = footprints(items[selected]);
      const x = clamp(Math.floor((event.clientX - rect.left) / rect.width * cols - w * dragging.offsetX), 0, cols - w);
      const y = clamp(Math.floor((event.clientY - rect.top) / rect.height * rows - h * dragging.offsetY), 0, rows - h);
      if (x < 0 || y < 0) return;
      const candidate = { ...items[selected], x, y };
      if (fits(items, candidate, room, selected)) {
        items[selected] = candidate;
        const piece = board.querySelector(`.planner-piece[data-index="${selected}"]`);
        if (piece) { piece.classList.remove("is-invalid"); piece.style.left = `${x / cols * 100}%`; piece.style.top = `${y / rows * 100}%`; }
        statusText(`Положение: ${x * CELL} × ${y * CELL} см`);
      } else { board.querySelector(`.planner-piece[data-index="${selected}"]`)?.classList.add("is-invalid"); statusText("Здесь предмет пересекается с мебелью или проёмом.", true); }
    }
    board.addEventListener("pointermove", movePointer);
    board.addEventListener("pointerup", (event) => {
      if (!dragging || dragging.pointerId !== event.pointerId) return;
      dragging = null; render(true);
    });
    board.addEventListener("pointercancel", () => { dragging = null; render(true); });
    lines.addEventListener("click", (event) => {
      const el = event.target.closest("[data-select-plan]");
      if (el) { selected = Number(el.dataset.selectPlan); renderSelectionOnly(); }
    });
    board.addEventListener("keydown", (event) => {
      if (selected < 0) return;
      const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (moves[event.key]) {
        event.preventDefault();
        const [dx, dy] = moves[event.key];
        tryChange({ ...items[selected], x: items[selected].x + dx, y: items[selected].y + dy });
      }
      if (event.code === "KeyR") { event.preventDefault(); turn(event.shiftKey ? -90 : 90); }
      if (event.key === "Delete") { event.preventDefault(); root.querySelector("[data-plan-remove]").click(); }
    });
    root.querySelector("[data-plan-save]").addEventListener("click", async () => {
      await window.MeraAuth?.ready;
      if (!window.MeraAuth?.user) {
        statusText("Для сохранения в базе войдите в личный кабинет. Черновик остаётся в этом браузере.", true);
        return;
      }
      if (items.some((it,i) => !fits(items,it,room,i))) {
        return statusText("Уберите мебель из зоны проёмов и проверьте пересечения.", true);
      }
      const name = nameField.value.trim();
      if (name.length < 2) { statusText("Введите название плана (минимум 2 символа).", true); return; }
      try {
        const saving = fingerprint();
        const result = await window.MeraAuth.request("/api/plans", {
          method: "POST", body: JSON.stringify({ name, room_width: room.width, room_length: room.length, room_height: room.height, interior:room.interior, items }),
        });
        snapshot = saving; indicate();
        statusText(`План «${name}» сохранён в вашем кабинете (№ ${result.id}).`);
      } catch (error) { statusText(`Ошибка сохранения: ${error.message}`, true); }
    });
    updateForm(); render();
    const savedId = Number(new URLSearchParams(location.search).get("plan"));
    if (savedId) (async () => {
      await window.MeraAuth.ready;
      if (!window.MeraAuth.user) { statusText("Войдите, чтобы открыть сохранённый план.", true); return; }
      try {
        const saved = await window.MeraAuth.request(`/api/plans/${savedId}`);
        room = { width: saved.room_width, length: saved.room_length, height: saved.room_height, interior:saved.interior };
        current="";stack.length=0;
        items = saved.items;
        selected = -1;
        nameField.value = saved.name;
        snapshot = fingerprint();
        updateForm(); render(); statusText(`Открыт план «${saved.name}».`);
      } catch (error) { statusText(`Не удалось открыть план: ${error.message}`, true); }
    })();
  };
  // Constructor is initialized when products have arrived.
  if (document.getElementById("studio-planner")) {
    productsReady.then((items) => {
      if (items.length) window.initMeraPlanner(document.getElementById("studio-planner"));
      else document.querySelector("#studio-planner [data-plan-status]").textContent = "Сервер каталога недоступен.";
    });
  }
})();
