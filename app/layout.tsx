import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { connection } from "next/server";
import { auth } from "@/auth";
import SpendwiseChatbot from "@/components/SpendwiseChatbot";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Spendwise",
  description: "Your personal finance analyzer and money management assistant.",
};

async function AuthenticatedChatbot() {
  await connection();

  const session = await auth();

  if (!session?.user?.id) {
    return null;
  }

  return <SpendwiseChatbot key={session.user.id} />;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}

        <Suspense fallback={null}>
          <AuthenticatedChatbot />
        </Suspense>
      </body>
    </html>
  );
}
