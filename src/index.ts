import { EmailMessage } from "cloudflare:email";

async function proxyEmailAction(message: ForwardableEmailMessage, env: Env) {
	const response = await fetch(env.WEBHOOK, {
		method: "POST",
		body: message.raw,
		headers: {
			Authorization: env.AUTHORIZATION,
			"MQT-Mail-From": message.from,
			"MQT-Mail-To": message.to,
			"MQT-Mail-Size": message.rawSize.toString(),
		},
	});

	if (response.status !== 200) {
		throw new Error(
			`Server responded with unexpected status code - ${response.status}`,
		);
	}

	const action =
		response.headers.get("MQT-Mail-Action")?.toLowerCase() ?? "drop";

	if (action === "reply") {
		const sender = response.headers.get("MQT-Mail-Sender");
		const to = response.headers.get("MQT-Mail-To") ?? message.from;

		if (!sender) throw new Error("`Sender` not present");
		if (!response.body) throw new Error("Missing reply body");

		const reply = new EmailMessage(sender, to, response.body);
		await message.reply(reply);
	} else if (action === "forward") {
		const target = response.headers.get("MQT-Mail-Target");
		if (!target) throw new Error("`Target` parameter not present");

		let headers: Headers | undefined = undefined;

		try {
			headers = await response.json();
		} catch (_) {}

		await message.forward(target, headers);
	} else if (action === "reject") {
		const reason = response.headers.get("MQT-Mail-Reason");
		if (!reason) throw new Error("`Reason` parameter not present");

		message.setReject(reason);
	} else if (action === "drop") {
	} else {
		throw new Error(`Unknown action: ${action}`);
	}
}

async function handleEmail(message: ForwardableEmailMessage, env: Env) {
	try {
		await proxyEmailAction(message, env);
	} catch (err) {
		console.error("Unexpected error:", err);

		if (env.ERRHOOK) {
			const trace = {
				message: "error while processing email",
				date: new Date().toISOString(),
				mail: {
					from: message.from,
					to: message.to,
					size: message.rawSize,
				},
				error:
					err instanceof Error
						? { message: err.message, stack: err.stack, name: err.name }
						: err,
			};

			await fetch(env.ERRHOOK, {
				method: "POST",
				body: JSON.stringify(trace),
			});
		}
	}
}

export default {
	async email(message, env, ctx): Promise<void> {
		await handleEmail(message, env);
	},
} satisfies ExportedHandler<Env>;
