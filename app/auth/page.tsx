"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2, Mail, Lock, ArrowLeft } from "lucide-react";
import Image from "next/image";
import { RESEND_COOLDOWN_SECONDS } from "@/lib/constants";

export default function AuthPage() {
  const router = useRouter();

  // Step states
  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [showInitialSetup, setShowInitialSetup] = useState(false);
  const [initialSetupName, setInitialSetupName] = useState("");
  const [initialSetupEmail, setInitialSetupEmail] = useState("");

  // Handle resend cooldown
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setInterval(() => {
        setResendCooldown((prev) => prev - 1);
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [resendCooldown]);

  // Check if we need initial setup
  useEffect(() => {
    checkInitialSetup();
  }, []);

  // Handle resend cooldown
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setInterval(() => {
        setResendCooldown((prev) => prev - 1);
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [resendCooldown]);

  const checkInitialSetup = async () => {
    try {
      const response = await fetch("/api/auth/initial-setup");
      if (response.ok) {
        const data = await response.json();
        if (data.needsSetup) {
          setShowInitialSetup(true);
        }
      }
    } catch (error) {
      console.error("Failed to check initial setup:", error);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to send code");
      }

      toast.success("Verification code sent to your email");
      setStep("otp");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to send code");
      toast.error(error instanceof Error ? error.message : "Failed to send code");
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code: otp }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Invalid code");
      }

      // Sign in with NextAuth using the OTP provider
      const result = await signIn("otp", {
        email,
        code: otp,
        redirect: false,
      });

      if (result?.error) {
        throw new Error("Authentication failed");
      }

      toast.success("Signed in successfully");

      // Redirect based on role
      const userRole = data.user?.role;
      if (userRole === "admin") {
        router.push("/dashboard");
      } else {
        router.push("/attendance");
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Invalid code");
      toast.error(error instanceof Error ? error.message : "Invalid code");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to resend code");
      }

      toast.success("New code sent to your email");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to resend code");
      toast.error(error instanceof Error ? error.message : "Failed to resend code");
    } finally {
      setIsLoading(false);
    }
  };

  const handleBackToEmail = () => {
    setStep("email");
    setOtp("");
    setError("");
  };

  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/initial-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: initialSetupName, email: initialSetupEmail }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Setup failed");
      }

      toast.success("Initial admin created. Please check your email for the verification code.");
      setShowInitialSetup(false);
      setEmail(initialSetupEmail);
      setStep("otp");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Setup failed");
      toast.error(error instanceof Error ? error.message : "Setup failed");
    } finally {
      setIsLoading(false);
    }
  };

  if (showInitialSetup) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-linear-to-br from-primary/10 via-background to-background p-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <div className="flex justify-center mb-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-primary/20 bg-primary/10">
                <Image src="/iqdaam.jpg" alt="Logo" width={66} height={66} />
              </div>
            </div>
            <h1 className="text-3xl font-bold text-foreground mb-2">Initial Setup</h1>
            <p className="text-muted-foreground">
              Create the first administrator account
            </p>
          </div>

          <Card>
            <CardHeader className="text-center">
              <CardTitle>Create Administrator</CardTitle>
              <CardDescription>
                Enter your details to create the first administrator account
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleInitialSetup} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="setup-name" className="text-sm font-medium">
                    Full Name
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="setup-name"
                      type="text"
                      placeholder="Enter your full name"
                      value={initialSetupName}
                      onChange={(e) => setInitialSetupName(e.target.value)}
                      className="pl-10"
                      required
                      disabled={isLoading}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="setup-email" className="text-sm font-medium">
                    Email
                  </Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="setup-email"
                      type="email"
                      placeholder="Enter your email"
                      value={initialSetupEmail}
                      onChange={(e) => setInitialSetupEmail(e.target.value)}
                      className="pl-10"
                      required
                      disabled={isLoading}
                    />
                  </div>
                </div>

                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Creating Account...
                    </>
                  ) : (
                    "Create Administrator"
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-linear-to-br from-primary/10 via-background to-background p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-primary/20 bg-primary/10">
              <Image src="/iqdaam.jpg" alt="Logo" width={66} height={66} />
            </div>
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-2">
            {step === "email" ? "Sign In" : "Verify Code"}
          </h1>
          <p className="text-muted-foreground">
            {step === "email"
              ? "Enter your email to receive a verification code"
              : `Enter the 6-digit code sent to ${email}`}
          </p>
        </div>

        <Card>
          <CardContent className="p-6">
            {step === "email" ? (
              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email" className="text-sm font-medium">
                    Email
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="Enter your email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10"
                      required
                      disabled={isLoading}
                    />
                  </div>
                </div>

                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Sending Code...
                    </>
                  ) : (
                    "Continue"
                  )}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleOtpSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="otp" className="text-sm font-medium">
                    Verification Code
                  </Label>
                  <Input
                    id="otp"
                    type="text"
                    placeholder="000000"
                    value={otp}
                    onChange={(e) => {
                      const value = e.target.value.replace(/\D/g, "").slice(0, 6);
                      setOtp(value);
                    }}
                    className="text-center text-2xl font-mono tracking-widest mt-2"
                    maxLength={6}
                    required
                    disabled={isLoading}
                    autoFocus
                  />
                  <p className="text-sm text-muted-foreground text-center">
                    Enter the 6-digit code from your email
                  </p>
                </div>

                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={isLoading || otp.length !== 6}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    "Verify & Sign In"
                  )}
                </Button>

                <div className="mt-6 space-y-4">
                  <div className="text-center">
                    <p className="text-sm text-muted-foreground">
                      Didn&apos;t receive the code?{" "}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleResendOtp}
                        disabled={isLoading || resendCooldown > 0}
                      >
                        {resendCooldown > 0
                          ? `Resend in ${resendCooldown}s`
                          : "Resend Code"}
                      </Button>
                    </p>
                  </div>

                  <div className="text-center">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleBackToEmail}
                      disabled={isLoading}
                      className="w-full"
                    >
                      <ArrowLeft className="w-4 h-4 mr-2" />
                      Change Email
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <div className="text-center mt-8">
          <p className="text-xs text-muted-foreground">
            Student Attendance Tracking System
          </p>
        </div>
      </div>
    </div>
  );
}