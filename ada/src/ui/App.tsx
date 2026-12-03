import { useEffect, useRef } from "react";
import { session } from "../session/GameSession";
import { useUI, type DialogId } from "../store/ui";
import { BuildMenu } from "./hud/BuildMenu";
import { DetailsPanel } from "./hud/DetailsPanel";
import { ExitConfirmDialog, GameMenuDialog, SaveCopyDialog } from "./hud/GameDialogs";
import { Legend, LayerMenu } from "./hud/LayerControls";
import { CameraDock } from "./hud/Minimap";
import { Busy, CursorHint, Fatal, Floaters, StatusLine, Toasts, TouchPlaceBar } from "./hud/Overlays";
import { StatsDialog } from "./hud/StatsDialog";
import { Toolbar } from "./hud/Toolbar";
import { ToolOptions } from "./hud/ToolOptions";
import { TopBar } from "./hud/TopBar";
import { HelpDialog } from "./menu/HelpDialog";
import { MainMenu } from "./menu/MainMenu";
import { NewGameDialog } from "./menu/NewGameDialog";
import { SavesDialog } from "./menu/SavesDialog";
import { SettingsDialog } from "./menu/SettingsDialog";

function Hud() {
  return (
    <div className="hud">
      <TopBar />
      <div className="left-dock">
        <Toolbar />
        <BuildMenu />
        <ToolOptions />
      </div>
      {/* Kamera paneli ayrıntılardan önce: telefonda alttan açılan ayrıntı paneli uzayınca
          sağ üstteki kamera düğmelerinin üstüne biner (Kapat düğmesi örtülmesin). */}
      <CameraDock />
      {/* Masaüstünde kutusuz (display: contents); telefonda alttan bir yığın: lejant, küçültülmüş
          ayrıntı panelinin hemen üstünde durur. */}
      <div className="sheet-stack">
        <Legend />
        <DetailsPanel />
      </div>
      <LayerMenu />
      <StatusLine />
      <TouchPlaceBar />
      <Floaters />
      <CursorHint />
    </div>
  );
}

const DIALOGS: Record<DialogId, () => React.JSX.Element> = {
  newGame: NewGameDialog,
  saves: SavesDialog,
  settings: SettingsDialog,
  help: HelpDialog,
  gameMenu: GameMenuDialog,
  exitConfirm: ExitConfirmDialog,
  saveCopy: SaveCopyDialog,
  stats: StatsDialog,
};

/** Yalnızca yığının en üstündeki pencere görünür; Esc bir öncekine döner. */
function Dialogs() {
  const top = useUI((s) => (s.dialogs.length ? s.dialogs[s.dialogs.length - 1] : null));
  if (!top) return null;
  const C = DIALOGS[top];
  return <C key={top} />;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const screen = useUI((s) => s.screen);
  const fatal = useUI((s) => s.fatal);
  const touch = useUI((s) => s.touchUI);

  useEffect(() => {
    if (canvasRef.current) session.mount(canvasRef.current);
  }, []);

  return (
    <div className={`app screen-${screen}${touch ? " touch" : ""}`}>
      <div className="viewport">
        <canvas ref={canvasRef} className="scene" data-testid="scene" />
      </div>
      {fatal ? <Fatal message={fatal} /> : screen === "menu" ? <MainMenu /> : <Hud />}
      <Dialogs />
      <Toasts />
      <Busy />
    </div>
  );
}
