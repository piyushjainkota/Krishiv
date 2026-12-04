export function calculateNetWeightQtl(grossWeightQtl: number, noOfBags: number, crop = ""): number {
  const bagDeductionQtl = crop.trim().toLowerCase() === "paddy" ? 0.009 : 0.007;
  return Number((grossWeightQtl - grossWeightQtl * 0.003 - noOfBags * bagDeductionQtl).toFixed(2));
}
