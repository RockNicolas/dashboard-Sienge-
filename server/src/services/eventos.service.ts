// Avisos ao vivo para o painel aberto no navegador (Server-Sent Events): quando o Sienge manda um webhook e os dados
// locais são atualizados, o servidor avisa aqui e a tela busca de novo — sem ninguém clicar em "↻ Sienge".
import type { Response } from 'express';
import type { AvisoAoVivo } from '../types';

const clientes = new Set<Response>();
const BATIMENTO_MS = 25_000; // comentário periódico: proxies não derrubam a conexão parada

export const EventosService = {
  /** Abre o fluxo SSE para um navegador já autenticado. */
  assinar(res: Response): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 5000\n\n');
    clientes.add(res);
    const batida = setInterval(() => res.write(': ok\n\n'), BATIMENTO_MS);
    res.on('close', () => { clearInterval(batida); clientes.delete(res); });
  },

  emitir(aviso: AvisoAoVivo): void {
    const msg = `event: ${aviso.tipo}\ndata: ${JSON.stringify(aviso)}\n\n`;
    for (const c of clientes) c.write(msg);
  },

  conectados: () => clientes.size,
};
