const https = require('https');

const API_URL = 'https://wiki.fosscell.org/api.php';
const USERNAME = process.env.WIKI_USER || (() => { console.error('❌ WIKI_USER env var not set. Set it before running.'); process.exit(1); })();
const PASSWORD = process.env.WIKI_PASS || (() => { console.error('❌ WIKI_PASS env var not set. Set it before running.'); process.exit(1); })();
const TITLE = 'WhatsApp_Contest_Automator';

const wikitext = `= WhatsApp Contest Automator =

'''Author:''' Pranav Peringeth | '''Club:''' CP HUB

The WhatsApp Contest Automator is an intelligent, state-aware WhatsApp automation system designed to ensure our club members never miss an upcoming competitive programming contest. It automatically scrapes Codeforces and LeetCode, computes local time conversions, and sends beautifully formatted alerts directly to our WhatsApp group.

----

== 🏗️ Architecture & Tech Stack ==

Instead of a basic Python script, the automator is built as a highly scalable, production-grade DevOps stack:

* '''Automation Engine:''' [https://n8n.io/ n8n] (Node-based workflow engine)
* '''WhatsApp Gateway:''' [https://evolution-api.com/ Evolution API] (WhatsApp Web Baileys implementation)
* '''Containerization:''' '''Docker''' & <code>docker-compose</code>
* '''Security:''' Full <code>.env</code> variable integration to protect API keys.

----

== 🧠 The "Smart" Notification Logic ==

The system is not a "dumb" cron job. It uses custom JavaScript logic within n8n to provide state-aware memory, ensuring the WhatsApp group is never spammed.

* '''The Weekly Contest Overview (Mondays & Thursdays, 6:00 PM IST):'''
  Checks if today is Mon/Thu and the time is at or past 18:00 IST. State is backed by '''n8n workflow static data (Postgres)'''. Sends a summary of the '''next upcoming contest per platform''' (not all contests). Sent only when both Codeforces and LeetCode return valid data — if either API fails, the day is not locked and the overview retries on the next run.
* '''The Morning "Contest Today" Alert (first run after 08:00 IST):'''
  Fires for each contest on today's IST date that has not yet been announced (tracked per contest ID). Shows both relative time and absolute IST time. Only active Codeforces phases (BEFORE, CODING) are shown — finished contests are excluded.
* '''The 1-Hour Emergency Siren 🚨:'''
  Fires when a contest is within 75 minutes of starting, per contest ID not already alerted. Shows the actual time remaining (e.g. "in 42 minutes"). State is committed only after successful message delivery.

----

== 🚀 Setup & Deployment Guide ==

To deploy this stack on a server or local machine:

=== 1. Configure Secrets ===
Create a <code>.env</code> file in the root directory to securely inject your credentials:
<pre>
# Evolution API Security
EVOLUTION_API_KEY=your_secure_password_here

# PostgreSQL Database (Evolution API Storage)
POSTGRES_USER=postgres
POSTGRES_PASSWORD=your_db_password_here
POSTGRES_DB=evolution
</pre>

=== 2. Spin up the Stack ===
Run the following command in the terminal to pull the images and start the background daemons:
<pre>
docker compose up -d
</pre>

=== 3. Connect WhatsApp ===
# Navigate to the Evolution API endpoint: <code>http://localhost:8080/instance/create</code>
# Pass your <code>apikey</code> in the Headers.
# Scan the returned base64 QR code with your WhatsApp app to link the bot.

=== 4. Import the Brain ===
# Open n8n at <code>http://localhost:5678</code>.
# Click '''Import from File''' and upload the <code>workflow.json</code> provided in the repository.
# Open the '''Send WhatsApp''' HTTP node and ensure your Target Group ID and API key are configured.
# Toggle the workflow to '''Active'''.

----

== 🔮 Future Improvements / Roadmap ==
* '''Platform Expansion:''' Add web scrapers for AtCoder, HackerRank, and CodeChef.
* '''Cloud Hosting:''' Migrate the Docker-compose stack from a local machine to an Oracle Cloud Always Free VM for 24/7 uptime.
* '''Interactive Commands:''' Upgrade the WhatsApp integration to listen for commands (e.g., <code>@bot next contest</code>) so users can query the schedule on demand.`;

let cookieJar = new Map();

async function fetchApi(params, isPost = false) {
    const url = new URL(API_URL);
    if (!isPost) {
        Object.keys(params).forEach(key => url.searchParams.append(key, params[key]));
    }
    url.searchParams.append('format', 'json');

    const options = {
        method: isPost ? 'POST' : 'GET',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Cookie': Array.from(cookieJar.entries()).map(([k,v]) => k+'='+v).join('; '),
            'Accept': 'application/json'
        }
    };

    let postData = '';
    if (isPost) {
        const bodyParams = new URLSearchParams(params);
        bodyParams.append('format', 'json');
        postData = bodyParams.toString();
        options.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        options.headers['Content-Length'] = Buffer.byteLength(postData);
    }

    return new Promise((resolve, reject) => {
        const req = https.request(url, options, (res) => {
            if (res.headers['set-cookie']) {
                res.headers['set-cookie'].forEach(c => {
                    const pair = c.split(';')[0];
                    const eqIdx = pair.indexOf('=');
                    if (eqIdx > 0) cookieJar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1));
                });
            }

            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                if (res.statusCode >= 400) {
                    return reject(new Error('HTTP ' + res.statusCode + ': ' + data));
                }
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(new Error('Failed to parse JSON: ' + data.substring(0, 500)));
                }
            });
        });

        req.on('error', reject);

        if (isPost) {
            req.write(postData);
        }
        req.end();
    });
}

async function run() {
    try {
        console.log("1. Fetching login token...");
        let res = await fetchApi({ action: 'query', meta: 'tokens', type: 'login' });
        const loginToken = res.query.tokens.logintoken;
        console.log("Login token acquired.");

        console.log("2. Logging in...");
        res = await fetchApi({
            action: 'login',
            lgname: USERNAME,
            lgpassword: PASSWORD,
            lgtoken: loginToken
        }, true);
        if (!res.login || res.login.result !== 'Success') {
            throw new Error("Login failed: " + JSON.stringify(res));
        }
        console.log("Login successful.");

        console.log("3. Fetching CSRF token...");
        res = await fetchApi({ action: 'query', meta: 'tokens', type: 'csrf' });
        const csrfToken = res.query.tokens.csrftoken;
        console.log("CSRF token acquired.");

        console.log("4. Updating page with Wikitext...");
        res = await fetchApi({
            action: 'edit',
            title: TITLE,
            text: wikitext,
            summary: 'Re-formatted document using proper Wikitext syntax',
            token: csrfToken
        }, true);

        if (res.error) {
            throw new Error("Edit failed: " + JSON.stringify(res.error));
        }

        console.log("SUCCESS! Page uploaded with correct formatting.");
        console.log(res);

    } catch (e) {
        console.error("ERROR:");
        console.error(e.message);
    }
}

run();
