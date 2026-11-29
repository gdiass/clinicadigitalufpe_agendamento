import { Module } from '@nestjs/common';
import { TelessaudeMockProvider } from './telessaude.mock';
import { TELESSAUDE_PROVIDER_TOKEN } from './telessaude.provider';

@Module({
  providers: [
    {
      provide: TELESSAUDE_PROVIDER_TOKEN,
      useFactory: () => {
        const modo = process.env.TELESSAUDE_PROVIDER ?? 'mock';
        if (modo === 'mock') {
          return new TelessaudeMockProvider();
        }
        // O provider HTTP entra quando o Time 08 publicar o contrato [VALIDAR].
        throw new Error(`TELESSAUDE_PROVIDER inválido: "${modo}". Por enquanto só existe "mock".`);
      },
    },
  ],
  exports: [TELESSAUDE_PROVIDER_TOKEN],
})
export class TelessaudeModule {}
