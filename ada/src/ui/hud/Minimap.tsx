import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { drawMap, mapToWorld, mapTransform, worldToMap, WorldMapImage } from "../map/worldMap";

const SIZE = 176;

/**
 * Mini harita: kameranın yönüne göre dönen ada haritası, görünen alanın çerçevesi.
 * Tıkla ya da sürükle: kamera oraya gider. Harita dünya değiştikçe (gecikmeli) yenilenir.
 */
function MinimapCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  const revision = useUI((s) => s.worldRevision);
  const gameId = useUI((s) => s.gameId);
  const imageRef = useRef<WorldMapImage | null>(null);
  const dirtyRef = useRef(true);

  useEffect(() => {
    const game = session.game;
    if (!game) return;
    if (!imageRef.current || imageRef.current.world !== game.world) {
      imageRef.current = new WorldMapImage(game.world);
      dirtyRef.current = true;
      return;
    }
    const t = setTimeout(() => {
      imageRef.current?.redraw();
      dirtyRef.current = true;
    }, 250);
    return () => clearTimeout(t);
  }, [revision, gameId]);

  useEffect(() => {
    const canvas = ref.current;
    const engine = session.engine;
    if (!canvas || !engine) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let lastKey = "";
    const draw = () => {
      const img = imageRef.current;
      const game = session.game;
      if (!img || !game) return;
      const cam = engine.camera;
      const key = `${cam.azimuth.toFixed(4)}:${cam.target.x.toFixed(2)}:${cam.target.z.toFixed(2)}:${cam.viewSize.toFixed(2)}:${cam.viewportWidth}:${cam.viewportHeight}`;
      if (key === lastKey && !dirtyRef.current) return;
      lastKey = key;
      dirtyRef.current = false;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const t = mapTransform(game.world, SIZE, cam.azimuth);
      drawMap(ctx, img.canvas, t);
      const pts = cam.footprint().map((p) => worldToMap(t, p.x, p.z));
      if (pts.length === 4) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.fillStyle = "rgba(255,255,255,0.12)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.95)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    };
    const unsub = engine.onFrame(draw);
    return () => {
      unsub();
    };
  }, []);

  const moveTo = (e: ReactPointerEvent<HTMLCanvasElement>, fly: boolean) => {
    const game = session.game;
    const engine = session.engine;
    if (!game || !engine) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = mapTransform(game.world, SIZE, engine.camera.azimuth);
    const [x, z] = mapToWorld(t, ((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE);
    if (fly) session.flyTo(x, z);
    else engine.camera.setState({ ...engine.camera.getState(), x, z });
  };

  return (
    <canvas
      ref={ref}
      className="minimap-canvas"
      style={{ width: SIZE, height: SIZE }}
      aria-label="Mini harita: tıklayarak kamerayı taşı"
      role="img"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        moveTo(e, true);
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1) moveTo(e, false);
      }}
    />
  );
}

export function CameraDock() {
  const show = useUI((s) => s.showMinimap);
  return (
    <div className="camera-dock">
      {show && (
        <div className="panel minimap">
          <MinimapCanvas />
        </div>
      )}
      <div className="cam-buttons" role="group" aria-label="Kamera">
        <button type="button" className="icon-btn" onClick={() => session.rotateCamera(-1)} title="Sola döndür (Q)" aria-label="Kamerayı sola döndür">
          <Icon name="rotateLeft" />
        </button>
        <button type="button" className="icon-btn" onClick={() => session.rotateCamera(1)} title="Sağa döndür (E)" aria-label="Kamerayı sağa döndür">
          <Icon name="rotateRight" />
        </button>
        <button type="button" className="icon-btn" onClick={() => session.zoom(1)} title="Yakınlaş (+)" aria-label="Yakınlaş">
          <Icon name="plus" />
        </button>
        <button type="button" className="icon-btn" onClick={() => session.zoom(-1)} title="Uzaklaş (−)" aria-label="Uzaklaş">
          <Icon name="minus" />
        </button>
        <button type="button" className="icon-btn" onClick={() => session.goHome()} title="Başlangıç adasına dön (Home)" aria-label="Başlangıç adasına dön">
          <Icon name="home" />
        </button>
        <button type="button" className="icon-btn" onClick={() => session.overview()} title="Bütün takımada" aria-label="Bütün takımadayı göster">
          <Icon name="overview" />
        </button>
        <button
          type="button"
          className={`icon-btn${show ? " on" : ""}`}
          onClick={() => useUI.setState({ showMinimap: !show })}
          title="Mini harita (M)"
          aria-label="Mini haritayı aç/kapat"
          aria-pressed={show}
        >
          <Icon name="map" />
        </button>
      </div>
    </div>
  );
}
