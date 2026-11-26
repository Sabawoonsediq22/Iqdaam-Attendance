"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mail,
  MailCheck,
  ShieldCheck,
  User,
  UserPlus,
  type LucideIcon,
} from "lucide-react";

import { AuthShell } from "@/components/auth/auth-shell";
import { OtpInput, type OtpInputHandle } from "@/components/auth/otp-input";
import { Loader } from "@/components/loader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  OTP_EXPIRY_MINUTES,
  OTP_LENGTH,
  RESEND_COOLDOWN_SECONDS,
} from "@/lib/constants";
import { cn } from "@/lib/utils";

type Step = "email" | "otp" | "success";
type PendingAction = "send" | "verify" | "resend" | "setup" | null;

interface AuthResponse {
  error?: string;
  message?: string;
  user?: {
    name?: string;
    role?: string;
  };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateEmail(value: string) {
  if (!value.trim()) return "Enter your email address.";
  if (!EMAIL_PATTERN.test(value.trim())) return "Enter a valid email address.";
  return "";
}

function formatCooldown(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

/** Turn terse server copy into friendly, actionable feedback. */
function friendlyOtpError(message: string) {
  if (/^invalid otp$/i.test(message)) {
    return "That code doesn't match. Check your email and try again.";
  }
  if (/expired/i.test(message)) {
    return "That code has expired. Request a new one below.";
  }
  if (/too many attempts/i.test(message)) {
    return "Too many incorrect attempts. Request a new code below.";
  }
  return message;
}

function toErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    if (
      error.name === "TypeError" ||
      /failed to fetch|networkerror|load failed/i.test(error.message)
    ) {
      return "Network error. Check your connection and try again.";
    }
    return error.message;
  }
  return fallback;
}

async function readJson(response: Response): Promise<AuthResponse> {
  try {
    return (await response.json()) as AuthResponse;
  } catch {
    return {};
  }
}

function StepProgress({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-medium tabular-nums text-muted-foreground">
        Step {current} of 2
      </span>
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2].map((step) => (
          <span
            key={step}
            className={cn(
              "h-1 w-5 rounded-full transition-colors",
              step <= current ? "bg-primary" : "bg-muted"
            )}
          />
        ))}
      </div>
    </div>
  );
}

function AuthHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
}) {
  return (
    <div className="space-y-4">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-5 w-5" />
      </div>
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          {title}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-[0.9375rem]">
          {description}
        </p>
      </div>
    </div>
  );
}

function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive" className="py-3">
      <AlertCircle className="h-4 w-4" />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export default function AuthPage() {
  const router = useRouter();

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const [emailError, setEmailError] = useState("");
  const [otpError, setOtpError] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  const [showInitialSetup, setShowInitialSetup] = useState(false);
  const [isCheckingSetup, setIsCheckingSetup] = useState(true);
  const [setupName, setSetupName] = useState("");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupNameError, setSetupNameError] = useState("");
  const [setupEmailError, setSetupEmailError] = useState("");

  const [signedInName, setSignedInName] = useState("");
  const [destination, setDestination] = useState("/dashboard");

  const emailInputRef = useRef<HTMLInputElement>(null);
  const setupNameRef = useRef<HTMLInputElement>(null);
  const setupEmailRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<OtpInputHandle>(null);

  const isBusy = pendingAction !== null;
  const firstName = signedInName.trim().split(/\s+/)[0] || "";

  /* --------------------------------------------------------------------- */
  /* Effects                                                               */
  /* --------------------------------------------------------------------- */

  // Resend cooldown: one timer at a time, always counting down.
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setResendCooldown((value) => Math.max(0, value - 1)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  // First-run check: is there an administrator yet?
  useEffect(() => {
    let cancelled = false;

    const checkInitialSetup = async () => {
      try {
        const response = await fetch("/api/auth/initial-setup");
        if (!response.ok) return;
        const data = (await response.json()) as { needsSetup?: boolean };
        if (!cancelled && data.needsSetup) {
          setShowInitialSetup(true);
        }
      } catch (error) {
        console.error("Failed to check initial setup:", error);
      } finally {
        if (!cancelled) setIsCheckingSetup(false);
      }
    };

    checkInitialSetup();

    return () => {
      cancelled = true;
    };
  }, []);

  // Give the confirmation a beat to register before navigating.
  useEffect(() => {
    if (step !== "success") return;
    const timer = window.setTimeout(() => router.replace(destination), 900);
    return () => window.clearTimeout(timer);
  }, [step, destination, router]);

  /* --------------------------------------------------------------------- */
  /* Handlers                                                              */
  /* --------------------------------------------------------------------- */

  const handleEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    const normalizedEmail = email.trim().toLowerCase();
    const validation = validateEmail(normalizedEmail);

    if (validation) {
      setEmailError(validation);
      setError("");
      setInfo("");
      emailInputRef.current?.focus();
      return;
    }

    setEmailError("");
    setError("");
    setInfo("");
    setPendingAction("send");

    try {
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const data = await readJson(response);

      if (!response.ok) {
        throw new Error(
          data.error || "We couldn't send a code. Please try again."
        );
      }

      setEmail(normalizedEmail);
      setOtp("");
      setOtpError("");
      setStep("otp");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      setError(
        toErrorMessage(error, "We couldn't send a code. Please try again.")
      );
    } finally {
      setPendingAction(null);
    }
  };

  const handleOtpSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    if (otp.length !== OTP_LENGTH) {
      setOtpError(`Enter the ${OTP_LENGTH}-digit code from your email.`);
      otpRef.current?.focus();
      return;
    }

    setOtpError("");
    setError("");
    setInfo("");
    setPendingAction("verify");

    try {
      const response = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code: otp }),
      });
      const data = await readJson(response);

      if (!response.ok) {
        throw new Error(data.error || "That code isn't valid. Please try again.");
      }

      const result = await signIn("otp", {
        email,
        code: otp,
        redirect: false,
      });

      if (!result || result.error) {
        throw new Error(
          "We verified your code but couldn't complete sign in. Please request a new code."
        );
      }

      setSignedInName(data.user?.name ?? "");
      setDestination(data.user?.role === "admin" ? "/dashboard" : "/attendance");
      setStep("success");
    } catch (error) {
      setOtpError(
        friendlyOtpError(
          toErrorMessage(error, "That code isn't valid. Please try again.")
        )
      );
      setOtp("");
      window.setTimeout(() => otpRef.current?.focus(), 0);
    } finally {
      setPendingAction(null);
    }
  };

  const handleResendOtp = async () => {
    if (isBusy || resendCooldown > 0) return;

    setError("");
    setOtpError("");
    setInfo("");
    setPendingAction("resend");

    try {
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await readJson(response);

      if (!response.ok) {
        throw new Error(
          data.error || "We couldn't resend the code. Please try again."
        );
      }

      setOtp("");
      setInfo(`A new code has been sent to ${email}.`);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      window.setTimeout(() => otpRef.current?.focus(), 0);
    } catch (error) {
      const message = toErrorMessage(
        error,
        "We couldn't resend the code. Please try again."
      );
      const waitMatch = message.match(/wait (\d+) seconds/i);
      if (waitMatch) {
        setResendCooldown(Number(waitMatch[1]));
      }
      setError(message);
    } finally {
      setPendingAction(null);
    }
  };

  const handleChangeEmail = () => {
    if (isBusy) return;
    setStep("email");
    setOtp("");
    setOtpError("");
    setError("");
    setInfo("");
    setResendCooldown(0);
    window.setTimeout(() => emailInputRef.current?.focus(), 60);
  };

  const handleInitialSetup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    const name = setupName.trim();
    const normalizedEmail = setupEmail.trim().toLowerCase();
    const nextNameError =
      name.length < 2 ? "Enter your full name." : "";
    const nextEmailError = validateEmail(normalizedEmail);

    setSetupNameError(nextNameError);
    setSetupEmailError(nextEmailError);
    setError("");

    if (nextNameError || nextEmailError) {
      if (nextNameError) setupNameRef.current?.focus();
      else setupEmailRef.current?.focus();
      return;
    }

    setPendingAction("setup");

    try {
      const response = await fetch("/api/auth/initial-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email: normalizedEmail }),
      });
      const data = await readJson(response);

      if (!response.ok) {
        throw new Error(
          data.error || "We couldn't create your account. Please try again."
        );
      }

      setEmail(normalizedEmail);
      setOtp("");
      setOtpError("");
      setError("");
      setInfo("");
      setShowInitialSetup(false);
      setStep("otp");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      setError(
        toErrorMessage(
          error,
          "We couldn't create your account. Please try again."
        )
      );
    } finally {
      setPendingAction(null);
    }
  };

  /* --------------------------------------------------------------------- */
  /* Render                                                                */
  /* --------------------------------------------------------------------- */

  if (isCheckingSetup) {
    return (
      <AuthShell>
        <div className="flex min-h-[360px] flex-col items-center justify-center">
          <Loader text="Preparing secure sign in…" />
        </div>
      </AuthShell>
    );
  }

  if (showInitialSetup) {
    return (
      <AuthShell>
        <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300">
          <div className="mb-8 flex min-h-8 items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
              <UserPlus className="h-3.5 w-3.5" />
              First-time setup
            </span>
            <StepProgress current={1} />
          </div>

          <AuthHeading
            icon={UserPlus}
            title="Set up your center"
            description="Create the first administrator account. We'll email you a verification code to confirm it's you."
          />

          <form
            onSubmit={handleInitialSetup}
            className="mt-8 space-y-5"
            noValidate
          >
            <div className="space-y-2">
              <Label htmlFor="setup-name">Full name</Label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  ref={setupNameRef}
                  id="setup-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="e.g. Ahmad Karimi"
                  value={setupName}
                  onChange={(event) => {
                    setSetupName(event.target.value);
                    if (setupNameError) setSetupNameError("");
                    if (error) setError("");
                  }}
                  aria-invalid={setupNameError ? true : undefined}
                  aria-describedby={
                    setupNameError ? "setup-name-error" : undefined
                  }
                  className={cn(
                    "h-11 pl-10 sm:h-10",
                    setupNameError &&
                      "border-destructive focus-visible:ring-destructive"
                  )}
                  disabled={isBusy}
                  required
                />
              </div>
              {setupNameError && (
                <p
                  id="setup-name-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {setupNameError}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="setup-email">Email address</Label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  ref={setupEmailRef}
                  id="setup-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={setupEmail}
                  onChange={(event) => {
                    setSetupEmail(event.target.value);
                    if (setupEmailError) setSetupEmailError("");
                    if (error) setError("");
                  }}
                  aria-invalid={setupEmailError ? true : undefined}
                  aria-describedby={
                    setupEmailError ? "setup-email-error" : undefined
                  }
                  className={cn(
                    "h-11 pl-10 sm:h-10",
                    setupEmailError &&
                      "border-destructive focus-visible:ring-destructive"
                  )}
                  disabled={isBusy}
                  required
                />
              </div>
              {setupEmailError && (
                <p
                  id="setup-email-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {setupEmailError}
                </p>
              )}
            </div>

            {error && <ErrorAlert>{error}</ErrorAlert>}

            <Button
              type="submit"
              className="h-11 w-full sm:h-10"
              disabled={isBusy}
            >
              {pendingAction === "setup" ? (
                <>
                  <Loader2 className="animate-spin" />
                  Creating account…
                </>
              ) : (
                <>
                  Create administrator account
                  <ArrowRight />
                </>
              )}
            </Button>

            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              This one-time setup is only available before the first
              administrator account exists.
            </p>
          </form>
        </div>
      </AuthShell>
    );
  }

  if (step === "success") {
    return (
      <AuthShell>
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center py-10 text-center motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-success">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h1 className="mt-5 text-2xl font-bold tracking-tight sm:text-3xl">
            You&apos;re signed in
          </h1>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">
            {firstName ? `Welcome back, ${firstName}. ` : ""}
            Taking you to your workspace…
          </p>
          <span className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-primary">
            <Loader2 className="h-4 w-4 animate-spin" />
            Redirecting
          </span>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div
        key={step}
        className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300"
      >
        <div className="mb-8 flex min-h-8 items-center justify-between gap-3">
          {step === "otp" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleChangeEmail}
              disabled={isBusy}
              className="-ml-2 h-8 px-2 text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft />
              Change email
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Secure sign in
            </span>
          )}
          <StepProgress current={step === "email" ? 1 : 2} />
        </div>

        {step === "email" ? (
          <>
            <AuthHeading
              icon={Mail}
              title="Welcome back"
              description="Enter your email address and we'll send you a one-time verification code. No password needed."
            />

            <form
              onSubmit={handleEmailSubmit}
              className="mt-8 space-y-5"
              noValidate
            >
              <div className="space-y-2">
                <Label htmlFor="email">Email address</Label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    ref={emailInputRef}
                    id="email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      if (emailError) setEmailError("");
                      if (error) setError("");
                    }}
                    onBlur={() => {
                      if (email.trim()) setEmailError(validateEmail(email));
                    }}
                    aria-invalid={emailError ? true : undefined}
                    aria-describedby={cn(
                      "email-hint",
                      emailError && "email-error"
                    )}
                    className={cn(
                      "h-11 pl-10 sm:h-10",
                      emailError &&
                        "border-destructive focus-visible:ring-destructive"
                    )}
                    disabled={isBusy}
                    required
                  />
                </div>
                <p id="email-hint" className="text-xs text-muted-foreground">
                  We&apos;ll send a one-time code to this address.
                </p>
                {emailError && (
                  <p
                    id="email-error"
                    role="alert"
                    className="text-sm text-destructive"
                  >
                    {emailError}
                  </p>
                )}
              </div>

              {error && <ErrorAlert>{error}</ErrorAlert>}

              <Button
                type="submit"
                className="h-11 w-full sm:h-10"
                disabled={isBusy}
              >
                {pendingAction === "send" ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Sending code…
                  </>
                ) : (
                  <>
                    Send verification code
                    <ArrowRight />
                  </>
                )}
              </Button>

              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                Only registered administrator and teacher emails can sign in.
              </p>
            </form>
          </>
        ) : (
          <>
            <AuthHeading
              icon={MailCheck}
              title="Check your email"
              description={
                <>
                  We sent a {OTP_LENGTH}-digit code to:
                  <span className="mt-2 flex w-fit max-w-full items-center rounded-md border border-card-border bg-muted/40 px-2.5 py-1.5 text-sm font-medium text-foreground">
                    <span className="break-all">{email}</span>
                  </span>
                </>
              }
            />

            <form
              onSubmit={handleOtpSubmit}
              className="mt-8 space-y-5"
              noValidate
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="otp">Verification code</Label>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    Expires in {OTP_EXPIRY_MINUTES} min
                  </span>
                </div>

                <OtpInput
                  ref={otpRef}
                  id="otp"
                  value={otp}
                  onChange={(value) => {
                    setOtp(value);
                    if (otpError) setOtpError("");
                    if (error) setError("");
                  }}
                  length={OTP_LENGTH}
                  disabled={isBusy}
                  invalid={Boolean(otpError)}
                  autoFocus
                  describedBy={
                    otpError ? "otp-hint otp-error" : "otp-hint"
                  }
                />

                <p
                  id="otp-hint"
                  className="text-center text-xs text-muted-foreground"
                >
                  Paste or type the {OTP_LENGTH}-digit code from your email.
                </p>

                {otpError && (
                  <p
                    id="otp-error"
                    role="alert"
                    className="flex items-start justify-center gap-1.5 text-center text-sm text-destructive"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{otpError}</span>
                  </p>
                )}
              </div>

              {info && (
                <Alert variant="success" className="py-3">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertDescription>{info}</AlertDescription>
                </Alert>
              )}

              {error && <ErrorAlert>{error}</ErrorAlert>}

              <Button
                type="submit"
                className="h-11 w-full sm:h-10"
                disabled={isBusy || otp.length !== OTP_LENGTH}
              >
                {pendingAction === "verify" ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Verifying…
                  </>
                ) : (
                  "Verify and sign in"
                )}
              </Button>

              <div className="flex flex-col items-center gap-1 pt-1 text-center">
                <p className="text-sm text-muted-foreground">
                  Didn&apos;t receive the code?
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleResendOtp}
                  disabled={isBusy || resendCooldown > 0}
                  className="h-8 px-2 text-primary hover:text-primary"
                >
                  {pendingAction === "resend" ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Sending…
                    </>
                  ) : resendCooldown > 0 ? (
                    `Resend in ${formatCooldown(resendCooldown)}`
                  ) : (
                    "Resend code"
                  )}
                </Button>
              </div>
            </form>
          </>
        )}
      </div>
    </AuthShell>
  );
}
