# Set up website orders, payment proofs and the staff dashboard

This takes about 15 minutes and only needs doing once. Use a laptop.

When it's done:
- **Customers** order on the website, upload DuitNow receipts, track their order, and send feedback.
- **The six of you** sign in at **coffeemakecozy.com/staff.html** to see orders live, check receipts, change order status, view each customer's history and feedback, and export everything to Excel.

## 1. Create your Supabase project

1. Go to **supabase.com** and click **Start your project**. Choose **Continue with GitHub** and use the GitHub account that owns this website.
2. Click **New project**:
   - **Name:** coffee-make-cozy
   - **Database password:** click **Generate a password** and save it somewhere safe. You won't need it day to day.
   - **Region:** **Southeast Asia (Singapore)**, which is closest to Johor.
   - **Plan:** Free
3. Click **Create new project** and wait about 2 minutes.

## 2. Create the database

1. In the left menu, open **SQL Editor** and click **New query**.
2. Open `setup.sql` from this folder, copy **all** of it, and paste it in.
3. Click **Run**. You should see "Success. No rows returned".

## 2b. Menu manager (run after step 2)

Open **coffeemakecozy.com/supabase/copy.html?f=menu**, tap **Copy**, paste into a new SQL Editor query and click **Run**. This lets the staff dashboard edit drinks, prices, photos and add-ons.

## 2c. Order notifications (optional, after step 2)

1. Open **coffeemakecozy.com/supabase/copy.html?f=notifications**, copy it, and run it in a new SQL Editor query.
2. In Supabase, open **Edge Functions** (the lightning-bolt icon) and choose **Deploy a new function → Via Editor**.
3. Name it exactly **notify-order**.
4. Open **coffeemakecozy.com/supabase/copy.html?f=function**, copy the code, and replace everything in the editor with it.
5. Click **Deploy function**.

Customers can then tap **Notify me** after ordering. Staff changing an order to Confirmed, Ready or Cancelled sends the alert automatically, and the order card also shows a one-tap WhatsApp update button.

## 2d. Order alerts on staff phones (optional, after 2c)

1. Open **coffeemakecozy.com/supabase/copy.html?f=staff**, copy it, and run it in a new SQL Editor query.
2. In **Edge Functions → notify-order → Code**, replace the code with **coffeemakecozy.com/supabase/copy.html?f=function** and click **Deploy**.
3. On each staff phone: open the dashboard (on iPhone, from the Home Screen icon), sign in, and tap **🔔 Turn on order alerts**.

## 3. Add your team

1. Open **Authentication → Sign In / Providers** (or **Authentication → Settings**) and turn **off** "Allow new users to sign up". Then only people you add can sign in.
2. Open **Authentication → Users → Add user → Create new user**. For each of the six of you, enter the email and a temporary password, tick **Auto Confirm User**, and click **Create user**.
3. Open **SQL Editor → New query**, paste this with your real emails (lowercase), and click **Run**:

   ```sql
   insert into public.staff (email, name) values
     ('coffeemakecozy@gmail.com', 'CMC'),
     ('friend1@gmail.com', 'Friend 1'),
     ('friend2@gmail.com', 'Friend 2')
   on conflict (email) do nothing;
   ```

To remove someone later, run `delete from public.staff where email = 'their@email.com';` and delete them under Authentication → Users.

## 4. Allow password reset emails to come back to your site

Open **Authentication → URL Configuration**:
- **Site URL:** `https://coffeemakecozy.com`
- **Redirect URLs:** add `https://coffeemakecozy.com/staff.html`

## 5. Send Claude the two connection values

Open **Project Settings → API** (it may be called **Data API** or **API Keys**) and copy:
- **Project URL**, which looks like `https://abcdefghijkl.supabase.co`
- **anon public** key (it may be labelled **publishable**). It's a long code.

Both are designed to be public, because the database rules control who can see what. **Never** send the `service_role` or `secret` key to anyone.

Claude puts them in `config.js`, and the website switches over from WhatsApp to website orders.

## Using the dashboard

- **Where:** go to **coffeemakecozy.com/staff.html** and sign in with the temporary password, then tap **Change password** (top right) to choose your own. "Forgot password?" emails only reach the Supabase account owner on the free plan, so if a friend forgets their password, the owner sets a new temporary one in Supabase → Authentication → Users.
- **New orders:** they appear instantly, with a sound, as long as the page is open.
- **Status:** change it to **Confirmed**, **Ready**, **Done** or **Cancelled**. Customers see the change on the tracking page.
- **Receipts:** tap **View payment screenshot** to check a DuitNow payment.
- **Customers tab:** tap a customer to see all their past orders.
- **Feedback tab:** tick **Follow-up done** once you've replied.
- **Exporting:** **Export (CSV)** opens in Excel or Google Sheets.

## Good to know

- **Free plan limits:** 500 MB of data and 1 GB of photos, which is thousands of orders.
- **Pausing:** if the project gets no activity for 7 days, Supabase pauses it and emails you. Open supabase.com and click **Restore project**. Regular orders keep it awake.
- **Changing the menu:** use the **Menu** tab in the staff dashboard. Prices, photos, sold out and new drinks update the website and the order totals together.

## Ordering hours (order now 5pm to 12:45am, otherwise order for later)

Run `supabase/ordering-hours.sql` once in the SQL Editor (or open `coffeemakecozy.com/supabase/copy.html?f=hours` and tap Copy).
While closed, the database only accepts orders for later (scheduled from 5pm), even if someone gets around the website. Staff see these marked SCHEDULED in the dashboard.
To change the hours later, edit `open_time` / `last_order_time` in the `shop_settings` table, and the times at the top of `script.js`.
