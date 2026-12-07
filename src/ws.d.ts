declare module "ws" {
  import { EventEmitter } from "node:events";
  import type { IncomingMessage } from "node:http";

  export class WebSocket extends EventEmitter {
    static OPEN: number;
    readyState: number;
    constructor(
      url: string,
      options?: { headers?: Record<string, string>; handshakeTimeout?: number },
    );
    send(data: string): void;
    close(): void;
    terminate(): void;
    on(event: "message", cb: (data: Buffer | string) => void): this;
    on(event: "error", cb: (err: Error) => void): this;
    on(event: "close", cb: () => void): this;
    on(event: "unexpected-response", cb: (req: IncomingMessage, res: IncomingMessage) => void): this;
    once(event: "open", cb: () => void): this;
    once(event: "error", cb: (err: Error) => void): this;
    removeAllListeners(event?: string): this;
  }
}
