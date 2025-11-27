import { EmailMessage } from "cloudflare:email";
import { createMimeMessage } from "mimetext";
import { z } from "zod";

const replySchema = z.strictObject({
	sender: z.string(),
	subject: z.string(),
	headers: z.record(z.string(), z.string()).default({}),
	messages: z.array(
		z.strictObject({
			contentType: z.string(),
			data: z.string(),
		}),
	),
	attachments: z
		.array(
			z.strictObject({
				filename: z.string(),
				key: z.string(),
				contentType: z.string(),
			}),
		)
		.default([]),
});

const forwardSchema = z.strictObject({
	target: z.string(),
	headers: z.record(z.string(), z.string()).optional(),
});

type OutgoingPayload = {
	from: string;
	to: string;
	rawSize: number;
};

async function forwardEmail(message: ForwardableEmailMessage, fd: FormData) {
	const headers = new Headers();

	const payload = forwardSchema.parse(JSON.parse(fd.get("payload") as string));

	if (payload.headers) {
		for (const [name, value] of Object.entries(payload.headers)) {
			headers.set(name, value);
		}
	}

	await message.forward(payload.target, headers);
}

async function replyEmail(message: ForwardableEmailMessage, fd: FormData) {
	const reply = createMimeMessage();
	const payload = replySchema.parse(JSON.parse(fd.get("payload") as string));

	reply.setSender(payload.sender);

	reply.headers.set("Subject", payload.subject);
	reply.headers.set("In-Reply-To", message.headers.get("Message-ID") as string);

	for (const [name, value] of Object.entries(payload.headers)) {
		if (value === "")
			reply.headers.fields = reply.headers.fields.filter(
				(f) => f.name.toLowerCase() !== name.toLowerCase(),
			);
		else reply.headers.set(name, value);
	}

	for (const message of payload.messages) {
		reply.addMessage(message);
	}

	for (const attachment of payload.attachments) {
		if (fd.has(attachment.key))
			reply.addAttachment({
				filename: attachment.filename,
				data: fd.get(attachment.key) as string,
				contentType: attachment.contentType,
			});
	}

	const replyEmail = new EmailMessage(
		payload.sender,
		message.from,
		reply.asRaw(),
	);

	await message.reply(replyEmail);
}

async function handleEmail(message: ForwardableEmailMessage, env: Env) {
	const raw = await new Response(message.raw).arrayBuffer();

	const payload: OutgoingPayload = {
		from: message.from,
		to: message.to,
		rawSize: message.rawSize,
	};

	const form = new FormData();

	form.set("payload", JSON.stringify(payload));
	form.set("raw", new Blob([raw]));

	const response = await fetch(env.WEBHOOK, {
		method: "POST",
		body: form,
		headers: {
			Authorization: env.AUTHORIZATION,
		},
	});

	if (response.status != 200)
		throw new Error(`error in remote (${response.status}): ${response.text()}`);

	const rfd = await response.formData();

	const kind = rfd.get("type");
	if (!kind) throw new Error("missing action type");

	if (kind === "forward") await forwardEmail(message, rfd);
	else if (kind === "reply") await replyEmail(message, rfd);
	else if (kind === "drop") {
	} else if (kind === "reject") {
		if (!rfd.has("reason")) throw new Error("missing reason in reject email");
		message.setReject(rfd.get("reason") as string);
	} else {
		throw new Error(`Unknown action type: ${kind}`);
	}
}

export default {
	async email(message, env, ctx): Promise<void> {
		try {
			await handleEmail(message, env);
		} catch (err) {
			console.error("Unexpected error:", err);
			if (env.ERRHOOK) {
				await fetch(env.ERRHOOK, {
					method: "POST",
					body: JSON.stringify({
						message: "error while processing email",
						error:
							err instanceof Error
								? { message: err.message, stack: err.stack }
								: err,
					}),
				});
			}
		}
	},
} satisfies ExportedHandler<Env>;
