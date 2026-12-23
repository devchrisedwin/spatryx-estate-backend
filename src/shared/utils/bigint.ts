declare global {
  interface BigInt {
    toJSON(): string;
  }
}

// Financial amounts are stored as BigInt minor currency units (kobo). JSON has
// no BigInt representation, so serialize BigInt as a decimal string to avoid
// precision loss on clients.
if (typeof BigInt.prototype.toJSON !== 'function') {
  BigInt.prototype.toJSON = function toJSON(this: bigint): string {
    return this.toString();
  };
}

export {};
