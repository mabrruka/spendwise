import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { connection } from "next/server";

/**
 * Returns the ID of the currently signed-in user.
 *
 * If no user is signed in, redirects to /signin.
 *
 * Use this helper in protected Spendwise pages,
 * server actions, and route handlers.
 */
export async function requireUser(): Promise<string> {
    // Ensure authentication runs at request time,
    // not during static prerendering.
    await connection();

    const session = await auth();

    const userId = session?.user?.id;

    if (!userId) {
        redirect("/signin");
    }

    return userId;
}