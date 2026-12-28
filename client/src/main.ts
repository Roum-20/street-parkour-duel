import "./style.css";
import { GameClient } from "./game/GameClient";

const game = new GameClient();

window.addEventListener("beforeunload", () => {
  game.dispose();
});
