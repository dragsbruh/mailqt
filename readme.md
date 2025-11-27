# mailqt

transparent email proxy for cloudflare email routing

its just an email worker that proxies the email requests to a different
server so you can avoid three cpu time restrictions you would have otherwise.

you can use this worker as a catch-all rule.

## usage

> **note 1:** you cannot send emails to arbitrary addresses via this unless the
>	address is verified on on your cloudflare email routing dashboard. this is a
> cloudflare limitation. i wish it wasnt tho. > you can still reply to emails it works fine.

> **note 2:** to save on cpu time mqt doesnt do much. so you must parse the email and add
> necessary email headers manually.

### configuration

this is configured via environment variables

```conf
AUTHORIZATION= # secret that will be sent with every request
WEBHOOK= # emails will be proxied to this url, authorization header is forwarded here
ERRHOOK= # any errors encountered will be sent here
```

### webhook handler

your primary webhook handler (`env:WEBHOOK`) will get a post request
on every email received. these headers are included:

- `MQT-Mail-From`: sender email address
- `MQT-Mail-To`: receiver email address
- `MQT-Mail-Size`: raw rfc message length
- `Authorization`: secret authorization key

and the request body will contain the raw email body which you must parse yourself.
both the raw email and reply email (if any) must be `rfc5322` compliant.

after processing the request, you can optionally choose to reply/forward/reject or
drop this email. it will be dropped by default otherwise.

behaviour action, along with its parameters are configured via response headers
and/or response body.

-  `MQT-Mail-Action`: must be either `drop`, `reject`, `forward` or `reply`

#### actions

1. `drop`
	literally, nothing happens.

2. `reject`

	reject this email message by returning a permanent SMTP error back to the
	connecting client including the given reason

	**parameters:**

	- `MQT-Mail-Reason`: (required)

3. `forward`

	forward this email message to a verified destination address of the account

	**parameters:**

	- `MQT-Mail-Target`: (required) this must be a verified address on your
		cloudflare email routers dashboard

4. `reply`

	reply to the sender of this email message

	**parameters:**

	- `MQT-Mail-Sender`: (required) the reply sender, usually the receiver of the original
		email but i tried and anything works. defaults to receiver of original email.
	- `MQT-Mail-To`: (optional) cloudflare lets you configure this probably design choice but
		please use the sender of the original email. by default it is set to original email's sender.
		might fail if you use a different address.

	**note:**

	you must always provide a proper `From:` header in email response, which must match with
	`MQT-Mail-Sender` or cloudflare will not forward your email.

	**response body:**

	the response body must be an rfc-compliant encoded email body with headers and optionally attachments.
	this is passed as-is back to cloudflare for delivery. **YOU MUST** read [the below](#replying)
	or delivery **WILL** fail.

### replying

you must provide these headers **in the email body** (not in http response)

- `From`: this must match with `MQT-Mail-Sender` parameter. or it will fail.
- `In-Reply-To`: this must be the same as the `Message-ID` header in original email body
- `Subject`
- `Date`: your library already probably does this for you.

im not entirely sure about the `Subject` and `Date` part so you can either
find it out the hard way or just take my word for it.

you must also have atleast one message added. the email can be multipart with attachments.

again, `From` **must** match with `MQT-Mail-Sender`. below is an example of using the
`mimetext` library to create an email response.

```ts
const reply = createMimeMessage();
reply.setSender("gabriel@hearth.is-a.dev");
const headers = {
	"MQT-Mail-Action": "reply",
	"MQT-Mail-Sender": reply.getSender()?.addr,
	"MQT-Mail-To": mailFrom,
};
```

or if youre rolling your own, then here is a raw email sample for which a mail was sent
by `dragsbruh@protonmail.com` to `hell@hearth.is-a.dev`, but `gabriel@hearth.is-a.dev`
was used as the sender in reply.

i redacted some unnecessary fields and replaced them with `.....` so that its neat.

**original email:**

```
Received: from mail-1.....protonmail.ch .....
.....
Date: Thu, 27 Nov 2025 18:39:38 +0000
To: "hell@hearth.is-a.dev" <hell@hearth.is-a.dev>
From: Furina De Fontaine!!! <dragsbruh@protonmail.com>
Subject: im entering you
Message-ID: <AL.....=@protonmail.com>
Feedback-ID: .....:user:proton
X-Pm-Message-ID: bb4.....
MIME-Version: 1.0
Content-Type: multipart/alternative;
 boundary="b1=_....."

..... // multipart stuff
```

**reply:**

```
Date: Thu, 27 Nov 2025 18:39:38 +0000
From: <gabriel@hearth.is-a.dev>
Message-ID: <.....@hearth.is-a.dev>
Subject: =?utf-8?B?TUFDSElORSBUVVJOIEJBQ0sgTk9X?= // RFC2047 encoded word syntax, not an error. translates to "MACHINE TURN BACK NOW"
MIME-Version: 1.0
In-Reply-To: <.....=@protonmail.com>
Content-Type: text/plain; charset=UTF-8
Content-Transfer-Encoding: 7bit

TURN BACK NOW OR YOU WILL BE CROSSING THE WILL OF GOD
```

source code for this is in [examples/index.ts](examples/index.ts)

you will most probably already be using a library, so just make sure you use the same
sender in `From` email header and `MQT-Mail-Sender` header and thats it.

### error webhooks

these are somewhat important, if on any stage the worker encounters an error it will send
details to `env:ERRHOOK` if present, otherwise it will be dropped. only basic email info are sent
such as `from` and `to`.

a json body is sent on errors

```json
{
	"message": "error while processing email",
	"date": "<ISO date string>",
	"mail": {
		"from": "<sender address>",
		"to": "<receiver address>",
		"size": "<size of raw email>",
	},
	"error": {
		"name": "<error name>",
		"message": "<error message>",
		"stack": "<error stack>",
	},
}
```

## deployment

[![deploy to cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dragsbruh/mailqt)
