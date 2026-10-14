import { createInterface } from 'node:readline/promises';

export interface CliIo {
  readonly interactive: boolean;
  ask(question: string): Promise<string>;
  print(message: string): void;
}

export function createConsoleIo(): CliIo & { close(): void } {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Le righe si leggono da un iteratore creato subito: con input da pipe non si perdono se arrivano prima della domanda.
  const lines = rl[Symbol.asyncIterator]();
  return {
    interactive: [process.stdin, process.stdout].every((stream) => stream.isTTY),
    ask: async (question) => {
      // Il prompt lo gestisce readline: su un terminale vero resta visibile anche quando si corregge la riga digitata.
      rl.setPrompt(question);
      rl.prompt();
      const next = await lines.next();
      return next.done ? '' : next.value;
    },
    print: (message) => {
      process.stdout.write(`${message}\n`);
    },
    close: () => {
      rl.close();
    },
  };
}
