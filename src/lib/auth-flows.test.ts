import { beforeEach, describe, expect, it, vi } from "vitest";

const userFind = vi.fn();
const userCreate = vi.fn();
const tokenCreate = vi.fn();
const consume = vi.fn();
const sendEmail = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: userFind, create: userCreate },
    passwordResetToken: { create: tokenCreate },
  },
}));
vi.mock("@/lib/rate-limit", () => ({
  consume,
  limits: {
    signUp: (address: string) => [{ bucket: "signup:addr", subject: address }],
    passwordReset: (email: string, address: string) => [
      { bucket: "reset:email", subject: email },
      { bucket: "reset:addr", subject: address },
    ],
  },
}));
vi.mock("@/lib/mailer", () => ({ sendEmail }));
vi.mock("@/i18n", () => ({
  getDictionary: async () => ({
    auth: {
      resetEmailSubject: "s",
      resetEmailHeading: "h",
      resetEmailCta: "c",
      resetEmailIgnore: "i",
    },
  }),
}));
vi.mock("@/lib/app-url", () => ({ appUrl: () => "https://example.test" }));
vi.mock("bcryptjs", () => ({
  default: { hash: async (p: string) => `hashed:${p}` },
}));

const { createReader, requestPasswordReset } = await import(
  "@/lib/auth-flows"
);

const ALLOWED = { ok: true } as const;

describe("createReader", () => {
  const args = {
    email: "nova@chytalnia.local",
    name: "Нова",
    password: "dovhyi-parol",
    address: "1.2.3.4",
  };

  beforeEach(() => {
    consume.mockReset().mockResolvedValue(ALLOWED);
    userFind.mockReset().mockResolvedValue(null);
    userCreate.mockReset().mockResolvedValue({ id: "u1" });
  });

  it("makes an account with the password hashed", async () => {
    expect(await createReader(args)).toEqual({ ok: true, userId: "u1" });

    const written = userCreate.mock.calls[0][0].data as Record<string, string>;
    expect(written.hashedPassword).toBe("hashed:dovhyi-parol");
    // The one thing that must never be stored as typed: no column holds
    // the password itself.
    expect(Object.values(written)).not.toContain("dovhyi-parol");
  });

  it("counts the attempt before writing anything", async () => {
    // An open sign-up form is how a database fills with accounts nobody
    // asked for, so the limit is spent even when the address is free.
    consume.mockResolvedValue({ ok: false, retryAfterMinutes: 42 });

    expect(await createReader(args)).toEqual({
      ok: false,
      reason: "tooManySignups",
      retryAfterMinutes: 42,
    });
    expect(userCreate).not.toHaveBeenCalled();
  });

  it("refuses an address that is already here", async () => {
    userFind.mockResolvedValue({ id: "someone" });

    expect(await createReader(args)).toEqual({
      ok: false,
      reason: "emailTaken",
    });
    expect(userCreate).not.toHaveBeenCalled();
  });

  it("survives two people claiming one address at once", async () => {
    // The check above is a different statement from the insert: both pass
    // it, and the loser used to get a crash page.
    userCreate.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));

    expect(await createReader(args)).toEqual({
      ok: false,
      reason: "emailTaken",
    });
  });

  it("does not swallow a different database failure", async () => {
    userCreate.mockRejectedValue(new Error("the disk is on fire"));

    await expect(createReader(args)).rejects.toThrow("the disk is on fire");
  });
});

describe("requestPasswordReset", () => {
  const args = { email: "seed@chytalnia.local", address: "1.2.3.4" };

  beforeEach(() => {
    consume.mockReset().mockResolvedValue(ALLOWED);
    userFind.mockReset();
    tokenCreate.mockReset().mockResolvedValue({});
    sendEmail.mockReset().mockResolvedValue(undefined);
  });

  it("sends a letter to an address that is registered", async () => {
    userFind.mockResolvedValue({ id: "u1", email: args.email });

    expect(await requestPasswordReset(args)).toEqual({ ok: true });
    expect(tokenCreate).toHaveBeenCalled();
    expect(sendEmail.mock.calls[0][0].to).toBe(args.email);
    // The link carries the raw token; the row keeps only its hash.
    expect(sendEmail.mock.calls[0][0].html).toContain("reset-password?token=");
    const row = tokenCreate.mock.calls[0][0].data as { tokenHash: string };
    expect(sendEmail.mock.calls[0][0].html).not.toContain(row.tokenHash);
  });

  it("answers an unknown address exactly as a known one", async () => {
    // Otherwise this form is a way of asking the app which addresses read
    // here, which is nobody's business but the owner's.
    userFind.mockResolvedValue(null);

    expect(await requestPasswordReset(args)).toEqual({ ok: true });
    expect(tokenCreate).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("still succeeds when the letter cannot be sent", async () => {
    // Delivery is not configured everywhere. The token is in the database
    // either way, and failing the request would strand the reader.
    userFind.mockResolvedValue({ id: "u1", email: args.email });
    sendEmail.mockRejectedValue(new Error("no RESEND_API_KEY"));

    expect(await requestPasswordReset(args)).toEqual({ ok: true });
    expect(tokenCreate).toHaveBeenCalled();
  });

  it("refuses once too many letters have gone out", async () => {
    consume.mockResolvedValue({ ok: false, retryAfterMinutes: 17 });

    expect(await requestPasswordReset(args)).toEqual({
      ok: false,
      reason: "tooManyResets",
      retryAfterMinutes: 17,
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
