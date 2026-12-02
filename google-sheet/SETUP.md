# Set up CMC Customer Records (Google Sheet)

This takes about 5 minutes and only needs doing once. Use a laptop or computer: Apps Script doesn't work in the phone app.

## 1. Make a blank Sheet

1. Go to **sheets.google.com** and sign in with **coffeemakecozy@gmail.com**.
2. Click **Blank spreadsheet**.
3. Name it **CMC Customer Records** (click "Untitled spreadsheet" at the top left).

## 2. Paste the script

1. In the Sheet, click **Extensions → Apps Script**. A new tab opens.
2. Delete everything in the editor (`function myFunction() { ... }`).
3. Open `Code.gs` from this folder, copy **all** of it, and paste it into the editor.
4. Click the **Save** icon (💾).

## 3. Build the tabs

1. In the toolbar, make sure **setup** is selected in the function dropdown, then click **▶ Run**.
2. Google asks for permission:
   - Click **Review permissions** and choose **coffeemakecozy@gmail.com**.
   - You'll see "Google hasn't verified this app". That's normal for your own script. Click **Advanced → Go to CMC Customer Records (unsafe)**, then **Allow**.
3. Go back to the Sheet tab. You should now have **Orders**, **Customers** and **Feedback** tabs and a message saying it's ready.

## 4. Turn on the website connection

1. Back in Apps Script, click **Deploy → New deployment**.
2. Click the ⚙️ next to "Select type" and choose **Web app**.
3. Set:
   - **Description:** CMC website
   - **Execute as:** Me (coffeemakecozy@gmail.com)
   - **Who has access:** Anyone
4. Click **Deploy**, then copy the **Web app URL**. It starts with `https://script.google.com/macros/s/` and ends with `/exec`.
5. Send that URL to Claude. If you're doing it yourself, paste it into `RECORDS_URL` near the top of `script.js` on the website.

"Anyone" only means the website can *send* new rows. Nobody can read your Sheet through this link. Only people you share the Sheet with can see the data.

## Using it

- **Orders:** a new row appears for every order sent from the website, with Status set to **New**. Change Status to **Confirmed**, **Done** or **Cancelled** as you go.
- **Customers:** updates itself. Don't type in it. Cancelled orders don't count towards spending.
- **Feedback:** tick **Follow-up done?** once you've replied.
- **Matching orders:** each WhatsApp order starts with an order number such as `CMC-5JSN68`. The same number is in the Order ID column.
- **On your phone:** install the **Google Sheets** app to view and update it.
- **Sharing with the team:** click **Share** in the Sheet and add your partners' emails as Editors.

## If you change the script later

Use **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. This keeps the same URL, so the website doesn't need changing.
