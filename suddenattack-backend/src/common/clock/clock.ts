import { Global, Injectable, Module } from '@nestjs/common';

/** Fonte de tempo injetável: regras de negócio usam `clock.now()`, nunca `new Date()` direto. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}

@Global()
@Module({
  providers: [Clock],
  exports: [Clock],
})
export class ClockModule {}
