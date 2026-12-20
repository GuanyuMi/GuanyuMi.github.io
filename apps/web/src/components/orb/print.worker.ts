// Paints the orb off the main thread. The page sends the latest motion state;
// the worker prints it into the transferred canvas and acknowledges, so the
// page never queues more than one frame ahead.
import { makePrint, type Motion } from './print';

export type PrintRequest =
  | { canvas: OffscreenCanvas }
  | { state: Motion; turn: number; size: number };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<PrintRequest>) => void) | null;
  postMessage(message: 'printed'): void;
};

let canvas: OffscreenCanvas | undefined;
let paint: ReturnType<typeof makePrint> | undefined;
let printedSize = 0;

scope.onmessage = ({ data }) => {
  if ('canvas' in data) {
    canvas = data.canvas;
    return;
  }
  if (canvas && data.size !== printedSize) {
    paint = makePrint(canvas, data.size);
    printedSize = data.size;
  }
  paint?.(data.state, data.turn);
  scope.postMessage('printed');
};
