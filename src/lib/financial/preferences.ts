export type PaymentChannel = "cash" | "debit" | "bank" | "split";
export function defaultPaymentChannel(): PaymentChannel {
  try {
    const v = localStorage.getItem("my-money:default-payment");
    return v === "debit" || v === "bank" || v === "split" ? "debit" : "cash";
  } catch {
    return "cash";
  }
}
export function savePaymentChannel(v: PaymentChannel) {
  try {
    localStorage.setItem("my-money:default-payment", v);
  } catch {
    /* Optional nonfinancial preference. */
  }
}
