import { Global, Injectable, Module } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

/** Fonte de aleatoriedade injetável: sorteios recebem uma semente daqui, nunca Math.random(). */
@Injectable()
export class RandomSource {
  /** 256 bits do CSPRNG do sistema, em hexadecimal. */
  seed(): string {
    return randomBytes(32).toString('hex');
  }
}

@Global()
@Module({
  providers: [RandomSource],
  exports: [RandomSource],
})
export class RandomModule {}
