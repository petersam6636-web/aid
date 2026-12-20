export function generateSixDigitCode(): string {
  const range = 1_000_000;
  const limit = Math.floor(0x1_0000_0000 / range) * range;

  while (true) {
    const values = new Uint32Array(1);
    crypto.getRandomValues(values);
    const value = values[0];
    if (value === undefined) {
      throw new Error("A secure random value could not be generated.");
    }
    if (value < limit) return String(value % range).padStart(6, "0");
  }
}
