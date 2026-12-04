import { createContext, useContext } from "react";

interface AuthContextType {
  authType: "google" | "local" | null;
  /** False until the saved session has been read on open (show loading, not the login screen). */
  checked: boolean;
  userId: string;
  email: string;
  name: string;
  picture: string;
  setAuthType: (type: "google" | "local" | null) => Promise<void>;
  getJwt: () => Promise<string | null>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(
  undefined,
);

export const useAuthContext = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuthContext must be used within an AuthProvider");
  }
  return context;
};
