// Software rasteriser for the ink orb. Pure: it only touches the canvas it is
// given, so it runs the same on the main thread or inside the print worker.
export type Motion = {
  time: number; flow: number; x: number; y: number; focus: number; pressure: number
  targetX: number; targetY: number; proximity: number; held: boolean
  pulse: number; originX: number; originY: number
}

// A periodic mesh around the sphere. The two open edges of each sheet can
// tilt independently. Projected x/y, camera depth and opacity share an index.
const around = 144
const across = 20
const stride = across + 1
const vertices = around * stride
const tau = Math.PI * 2

export function makePrint(canvas: HTMLCanvasElement | OffscreenCanvas, size: number) {
  const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  canvas.width = canvas.height = size
  const print = ctx.createImageData(size, size)
  const pixels = new Uint32Array(print.data.buffer)
  const ink = new Float32Array(pixels.length)
  const grain = new Float32Array(pixels.length)
  const x = new Float32Array(vertices)
  const y = new Float32Array(vertices)
  const z = new Float32Array(vertices)
  const opacity = new Float32Array(vertices)
  let seed = 310
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    grain[i] = seed / 4294967296
  }

  // The projection below soft-clamps every vertex inside .987 of the radius, so
  // ink can only land in this disc. Clear and print just its row spans; the
  // corners are painted as paper once and never touched again.
  const paper = 0xfffafafa
  pixels.fill(paper)
  const spanStart = new Int32Array(size)
  const spanEnd = new Int32Array(size)
  const centre = size * .5 - .5
  const reach = size * .5 * .99 + 2
  for (let row = 0; row < size; row++) {
    const dy = row - centre
    const half = reach * reach - dy * dy
    if (half <= 0) continue
    const w = Math.sqrt(half)
    spanStart[row] = Math.max(0, Math.floor(centre - w))
    spanEnd[row] = Math.min(size, Math.ceil(centre + w) + 1)
  }

  // Orthographic projection. Half-open scanlines cover each shared edge once.
  // Black ink transmits a fraction of the paper light through each layer,
  // so both sides of a fold can be composited in any order.
  function triangle(a: number, b: number, c: number) {
    if (y[b] < y[a]) { const swap = a; a = b; b = swap }
    if (y[c] < y[b]) { const swap = b; b = c; c = swap }
    if (y[b] < y[a]) { const swap = a; a = b; b = swap }
    const end = Math.min(size, Math.ceil(y[c]))
    for (let row = Math.max(0, Math.ceil(y[a])); row < end; row++) {
      const lo = row < y[b] ? a : b
      const hi = row < y[b] ? b : c
      const u = (row - y[a]) / (y[c] - y[a])
      const v = (row - y[lo]) / (y[hi] - y[lo])
      const left = x[a] + (x[c] - x[a]) * u
      const right = x[lo] + (x[hi] - x[lo]) * v
      const start = Math.max(0, Math.ceil(Math.min(left, right)))
      const stop = Math.min(size, Math.ceil(Math.max(left, right)))
      if (stop <= start) continue
      const first = opacity[a] + (opacity[c] - opacity[a]) * u
      const last = opacity[lo] + (opacity[hi] - opacity[lo]) * v
      const step = (last - first) / (right - left)
      let density = first + (start - left) * step
      for (let i = row * size + start, limit = row * size + stop; i < limit; i++) {
        ink[i] += (1 - ink[i]) * density
        density += step
      }
    }
  }

  function shadeAndProject() {
    // Cross the mesh tangents to measure how close the film is to edge-on.
    for (let i = 0; i < vertices; i++) {
      const prev = (i + vertices - stride) % vertices
      const next = (i + stride) % vertices
      const left = i % stride === 0 ? i : i-1
      const right = i % stride === across ? i : i+1
      const ax = x[next]-x[prev], ay = y[next]-y[prev], az = z[next]-z[prev]
      const bx = x[right]-x[left], by = y[right]-y[left], bz = z[right]-z[left]
      const nx = ay*bz - az*by, ny = az*bx - ax*bz, nz = ax*by - ay*bx
      const length = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1
      const grazing = 1 - Math.abs(nz) / length
      const edge = Math.abs(2 * (i % stride) / across - 1)
      const tone = .025 + .045 * edge + 1.09 * grazing ** 1.52 + .26 * edge ** 14 + .21 * Math.abs(ny) / length
      opacity[i] = Math.max(0, Math.min(.988, tone * (.78 + .82 * z[i] - .4 * y[i])))
    }
    for (let i = 0; i < vertices; i++) {
      x[i] = (1 + x[i]) * size * .5 - .5
      y[i] = (1 + y[i]) * size * .5 - .5
    }
    for (let i = 0; i < vertices; i++) {
      if (i % stride === across) continue
      const next = (i + stride) % vertices
      triangle(i, next, i+1)
      triangle(i+1, next, next+1)
    }
  }

  return (s: Motion, turn = 0) => {
    for (let row = 0; row < size; row++) ink.fill(0, row * size + spanStart[row], row * size + spanEnd[row])
    const t = s.flow + 7.46
    const cycle = s.time * 1.04 + .21 * Math.sin(s.time * .63)
    const phase = cycle + .29 * (1 - Math.cos(cycle))
    const breath = -Math.cos(phase)
    const radius = .931 + .021 * breath - .014 * s.pressure
    const fx = s.focus * s.x, fy = s.focus * s.y
    const pulse = Math.min(1, s.pulse * 9) * Math.max(0, 1 - s.pulse / 1.7) ** 2
    // The outer film follows the silhouette. Keep the inner one transverse
    // to it so the two openings never face the viewer at the same time.
    for (let sheet = 0; sheet < 2; sheet++) {
      const side = sheet ? -1 : 1
      const yaw = (sheet ? -.16 : -.42) * fx + .23 * Math.sin(Math.PI * turn)
      const cy = Math.cos(yaw), sy = Math.sin(yaw)
      const tilt = sheet ? 1.55 - .12*Math.sin(1.14*t) + .12*fy : .08 + .19*Math.sin(.91*t) + .25*fy
      const ct = Math.cos(tilt), st = Math.sin(tilt)
      const roll = side * .48 + .36 * Math.sin(.8 * t) + t * .28 + .32 + 2.1 * turn
      const cr = Math.cos(roll), sr = Math.sin(roll)
      for (let j = 0; j < around; j++) {
        const u = tau * j / around
        const cu = Math.cos(u), su = Math.sin(u)
        const arc = 2 * u + side * t * 1.42 + sheet * 1.6
        const bend = Math.sin(arc)
        const latitude = (sheet ? .4 : .07) + .26 * bend + .10 * Math.sin(3*u - t + sheet)
        const width = .37 + (sheet ? .23 : .14) * Math.cos(arc + .7) + .025 * breath
        const curl = (sheet ? .22 : .36) + .18 * Math.sin(arc - t * .65)
        for (let k = 0; k <= across; k++) {
          const i = j * stride + k
          const v = 2*k/across - 1
          const lat = latitude + width*v + .14 * (1-v*v) * bend - (sheet ? .5 * (1-v) * (latitude-width-.08*bend) : 0)
          const r = radius * (1 + .012 * bend - curl * (.5 + .5*v))
          const ring = r * Math.cos(lat)
          const px = ring * cu
          const py = r * Math.sin(lat)
          const pz = ring * su
          const ty = ct * py - st * pz
          const tz = st * py + ct * pz
          const tx = cy * px + sy * tz
          const depth = cy * tz - sy * px
          const dx = cr * tx - sr * ty - s.x
          const dy = sr * tx + cr * ty - s.y
          const freedom = sheet ? .66 + .31*v : .84 + .16*v
          const weight = freedom * (.68 + .27 * depth) / (1 + 5 * (dx*dx + dy*dy))
          const angle = weight * (.73*s.focus + 1.75*s.pressure)
          const ca = Math.cos(angle), sa = Math.sin(angle)
          const pull = weight * (.13*s.focus + .14*s.pressure)
          let screenX = s.x + (ca*dx - sa*dy) * (1-pull)
          let screenY = s.y + (sa*dx + ca*dy) * (1-pull)
          let screenZ = depth + .14 * weight * s.pressure
          if (pulse > 0) {
            const distance = Math.hypot(screenX - s.originX, screenY - s.originY)
            const front = distance - 1.45*s.pulse
            const ripple = freedom * pulse * Math.sin(11*front) / (1 + 23*front*front)
            screenX += .09 * (screenX - s.originX) * ripple
            screenY += .09 * (screenY - s.originY) * ripple
            screenZ += .18 * ripple
          }
          const extent = Math.sqrt(screenX*screenX + screenY*screenY)
          const falloff = Math.max(0, extent - .88)
          const scale = extent > .88 ? (.88 + .107 * Math.tanh(falloff / .107)) / extent : 1
          x[i] = screenX * scale
          y[i] = screenY * scale
          z[i] = screenZ
        }
      }
      shadeAndProject()
    }

    // Print after compositing: the paper grain stays fixed as the mesh turns.
    for (let row = 0; row < size; row++) {
      for (let i = row * size + spanStart[row], end = row * size + spanEnd[row]; i < end; i++) {
        const amount = ink[i]
        if (!amount) {
          pixels[i] = paper
          continue
        }
        // Same maths as Math.min/max/round, without the calls in the hottest loop.
        const raw = (amount - grain[i]) * 4 + .5
        const fleck = raw < 0 ? 0 : raw > 1 ? 1 : raw
        const value = (250.5 - 241 * (.42 * amount + .58 * fleck)) | 0
        pixels[i] = 0xff000000 | value * 0x010101
      }
    }
    ctx.putImageData(print, 0, 0)
  }
}
