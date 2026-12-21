import type { Metadata } from "next";
import { ChatClient } from "../_components/chat-client";

export const metadata: Metadata = { title: "Start with Uniplanr", description: "Chat with Uniplanr to find the Swedish master's programmes you are eligible for and get a dated plan." };
export default function StartPage() { return <ChatClient />; }
