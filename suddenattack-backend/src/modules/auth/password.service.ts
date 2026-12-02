import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** argon2id (padrão do @node-rs/argon2: m=19 MiB, t=2, p=1 — mínimo recomendado pela OWASP). */
@Injectable()
export class PasswordService {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return hash(password);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /** Gasta o mesmo tempo de uma verificação real quando o e-mail não existe (evita enumeração). */
  async verifyAgainstDummy(password: string): Promise<false> {
    this.dummyHash ??= hash('senha-inexistente-para-equalizar-tempo');
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
