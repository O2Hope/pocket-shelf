const games = [...document.querySelectorAll(".games input")];
const all = document.querySelector("#all");
const clear = document.querySelector("#clear");
const sd = document.querySelector("#sd");
const wifi = document.querySelector("#wifi");
const total = document.querySelector("#total");
const space = document.querySelector("#space");
const dialog = document.querySelector("#preview");
const details = document.querySelector("#game-info");
const transfer = document.querySelector("#transfer-info");
const amount = (mb) =>
  mb < 1024 ? mb + " MB" : (mb / 1024).toFixed(2) + " GB";
function update() {
  const selected = games.filter((game) => game.checked);
  const size = selected.reduce(
    (sum, game) => sum + Number(game.dataset.size),
    0,
  );
  const left = 2048 - size;
  total.textContent = selected.length + " selected · " + amount(size);
  space.textContent =
    left < 0 ? amount(-left) + " short" : "≈ " + amount(left) + " left";
  document.querySelector(".demo").classList.toggle("short", left < 0);
  document.querySelector("#used").style.width =
    Math.min(25, (size / 8192) * 100) + "%";
  all.textContent =
    selected.length === games.length ? "Deselect all" : "Select all";
  clear.disabled = sd.disabled = wifi.disabled = !selected.length;
}
function select(checked) {
  for (const game of games) game.checked = checked;
  update();
}
all.onclick = () => select(!games.every((game) => game.checked));
clear.onclick = () => select(false);
function show(title, game) {
  document.querySelector("#preview-title").textContent = title;
  details.hidden = !game;
  transfer.hidden = !!game;
  dialog.showModal();
}
for (const game of games) {
  game.onchange = update;
  const cover = game.previousElementSibling;
  cover.onclick = () => {
    const name = document.createElement("h3");
    const title = cover.querySelector(".title");
    name.textContent = title.title || title.textContent;
    const metadata = document.createElement("p");
    metadata.textContent =
      "Nintendo · " + cover.querySelector(".size").textContent;
    details.replaceChildren(
      cover.querySelector("img").cloneNode(),
      name,
      metadata,
    );
    show("Game details", game);
  };
}
for (const button of [sd, wifi]) {
  button.onclick = () => {
    document.querySelector("#batch").textContent =
      total.textContent + (button === sd ? " · " + space.textContent : "");
    document.querySelector("#card-options").hidden = button !== sd;
    document.querySelector("#network-options").hidden = button !== wifi;
    show(button.textContent.trim());
  };
}
update();
