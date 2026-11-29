import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">登录</h1>
      <Suspense fallback={<div className="h-56" />}>
        <LoginForm />
      </Suspense>
    </>
  );
}
