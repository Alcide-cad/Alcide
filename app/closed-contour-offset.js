function cadOffsetDirection(click, ring, bounds) {
 if (click.X < bounds.left || click.X > bounds.right || click.Y < bounds.top || click.Y > bounds.bottom) return 1;
 const location = ClipperLib.Clipper.PointInPolygon(click, ring);
 if (location === -1) throw Error('Cliquez à l’intérieur ou à l’extérieur du contour.');
 return location === 1 ? -1 : 1;
}
// A passage exactly twice the inset can retain a one-grid-cell bridge after
// integer rounding on oblique edges. Probe each island separately so that an
// unrelated small island is preserved. Restore the distance on each split part.
function cadSeparateTouchingOffset(path, miterLimit) {
 const {ClipperOffset, JoinType, EndType} = ClipperLib;
 function shift(ring, delta) {
  const offset = new ClipperOffset(miterLimit), result = [];
  offset.AddPath(ring, JoinType.jtMiter, EndType.etClosedPolygon);
  offset.Execute(result, delta);
  return result;
 }
 const gridTolerance = 3;
 const islands = shift(path, -gridTolerance);
 if (islands.length < 2) return [path];
 return islands.flatMap(island => shift(island, gridTolerance));
}
// Clipper works on an integer grid. A local origin keeps survey coordinates
// from consuming the precision needed for small offsets.
function cadClosedOffset(points, distance) {
 const origin = points[0];
 const miterLimit = 20;
 let extent = 0;
 const tangents = points.map(([x, y], i) => {
  extent = Math.max(extent, Math.abs(x - origin[0]), Math.abs(y - origin[1]));
  const next = points[(i + 1) % points.length];
  const dx = next[0] - x, dy = next[1] - y, length = Math.hypot(dx, dy);
  if (length < 1e-8) throw Error('Contour contenant un segment nul.');
  return [dx / length, dy / length];
 });
 for (const [i, [x, y]] of tangents.entries()) {
  const next = tangents[(i + 1) % tangents.length];
  if (1 + x * next[0] + y * next[1] < 2 / (miterLimit * miterLimit)) throw Error('Angle trop aigu pour un décalage fiable.');
 }
 const scale = Math.min(Math.max(1e6, 1e6 / distance), 1e12 / (extent + miterLimit * distance));
 if (!(scale * distance >= 2)) throw Error('Distance trop petite pour la précision de ce contour.');
 const toGrid = ([x, y]) => ({X: Math.round((x - origin[0]) * scale), Y: Math.round((y - origin[1]) * scale)});
 const ring = points.map(toGrid);
 const {Clipper, ClipperOffset, JoinType, EndType, PolyFillType} = ClipperLib;
 if (ring.length < 3 || !Clipper.Area(ring)) throw Error('Le contour doit délimiter une surface.');
 const clockwise = !Clipper.Orientation(ring);
 const bounds = Clipper.GetBounds([ring]);
 const offset = new ClipperOffset(miterLimit);
 offset.AddPath(ring, JoinType.jtMiter, EndType.etClosedPolygon);
 const results = new Map();
 return side => {
  const direction = cadOffsetDirection(toGrid(side), ring, bounds);
  if (!results.has(direction)) {
   const raw = [];
   offset.Execute(raw, direction * distance * scale);
   const simple = Clipper.SimplifyPolygons(raw, PolyFillType.pftNonZero);
   const rings = direction < 0 ? simple.flatMap(path => cadSeparateTouchingOffset(path, miterLimit)) : simple;
   // Grid rounding can leave redundant, nearly collinear vertices on oblique edges.
   const paths = Clipper.CleanPolygons(rings, 2).filter(path => path.length >= 3).map(path => {
    if (clockwise) path.reverse();
    return path.map(p => [origin[0] + p.X / scale, origin[1] + p.Y / scale]);
   });
   results.set(direction, paths);
  }
  const paths = results.get(direction);
  if (!paths.length) throw Error('Le décalage intérieur supprimerait tout le contour.');
  return paths;
 };
}
