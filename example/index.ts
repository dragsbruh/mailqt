import { serve } from "bun";
import PostalMime from "postal-mime";
import { createMimeMessage } from "mimetext";

// im not handling worker errors here, keep that in mind

const port = 8080;

serve({
	port: port,

	async fetch(req) {
		const mailFrom = req.headers.get("MQT-Mail-From")!;
		// const mailTo = req.headers.get("MQT-Mail-To")!;

		const raw = await req.arrayBuffer();
		const email = await new PostalMime().parse(raw);

		const messageID =
			email.messageId ??
			email.headers.find((h) => h.key.toLowerCase() === "message-id")?.value ??
			undefined;

		const reply = createMimeMessage();

		reply.setSender("gabriel@hearth.is-a.dev");
		reply.headers.set("Subject", "MACHINE TURN BACK NOW");
		if (messageID) reply.headers.set("In-Reply-To", messageID);

		reply.addMessage({
			contentType: "text/plain",
			data: `TURN BACK NOW OR YOU WILL BE CROSSING THE WILL OF GOD`,
		});

		const headers = {
			"MQT-Mail-Action": "reply",
			"MQT-Mail-Sender": reply.getSender()?.addr!,
			"MQT-Mail-To": mailFrom,
		};

		return new Response(reply.asRaw(), {
			status: 200,
			headers,
		});
	},
});

console.log(`Webhook listening on http://localhost:${port}`);
