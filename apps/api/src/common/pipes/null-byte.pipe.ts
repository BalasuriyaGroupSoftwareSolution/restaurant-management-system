import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';

@Injectable()
export class NullBytePipe implements PipeTransform {
  private validate(value: unknown): void {
    if (typeof value === 'string') {
      if (value.includes('\0')) {
        throw new BadRequestException('Null byte characters are not allowed');
      }
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        this.validate(item);
      }
      return;
    }

    if (value && typeof value === 'object') {
      for (const v of Object.values(value as Record<string, unknown>)) {
        this.validate(v);
      }
    }
  }

  transform(value: unknown): unknown {
    this.validate(value);
    return value;
  }
}
