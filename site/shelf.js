const games = [...document.querySelectorAll(".games button")];
const all = document.querySelector("#all");
const clear = document.querySelector("#clear");
function update() {
  const selected = games.filter(
    (game) => game.getAttribute("aria-pressed") === "true",
  );
  const size =
    selected.reduce((sum, game) => sum + Number(game.dataset.size), 0) / 1024;
  document.querySelector("#total").textContent =
    selected.length + " selected · " + size.toFixed(2) + " GB";
  document.querySelector("#space").textContent =
    (4 - size).toFixed(2) + " GB left";
  document.querySelector("#used").style.width = (size / 8) * 100 + "%";
  all.disabled = selected.length === games.length;
  clear.disabled = !selected.length;
}
function select(items, value) {
  items.forEach((game) => game.setAttribute("aria-pressed", String(value)));
  update();
}
games.forEach(
  (game) =>
    (game.onclick = () =>
      select([game], game.getAttribute("aria-pressed") !== "true")),
);
all.onclick = () => select(games, true);
clear.onclick = () => select(games, false);
update();
