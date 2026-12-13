# Free Tier and cost notes

AWS Free Tier terms are account-plan and service dependent. Recheck the AWS Billing console for the account and Region before deployment.

## Free account plan versus paid account plan

AWS currently describes a Free account plan that provides a signup credit, limited service access, and no charges during the plan. It ends after six months or when credits are exhausted, whichever happens first; the account then closes unless upgraded. The Free account plan activates Always Free offers only. A Paid plan can use additional services and short-term offers, but usage beyond an allowance or credit balance can be billed. See [AWS plan comparison](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) and [Free Tier usage tracking](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/tracking-free-tier-usage.html).

The service-specific limits below are not a universal project cost estimate. AWS pricing varies by Region and can also include storage, data transfer, logs, and other metered usage.

## Starter defaults and published offers

- **Lambda:** AWS lists an Always Free allowance of up to 1 million requests and 400,000 GB-seconds per month. The CDK function uses 128 MB memory, a 10-second timeout, and a reserved concurrency cap of 5.
- **DynamoDB:** AWS lists an Always Free allowance of up to 25 GB of storage and 25 provisioned read and write capacity units. This stack defaults to provisioned billing with 1 RCU and 1 WCU. The allowance is shared with other account tables; traffic beyond provisioned capacity can be throttled, while capacity above applicable free limits may be billed on a Paid plan.
- **API Gateway:** AWS lists 1 million HTTP API calls per month for up to 12 months for eligible new customers. This is not a permanent always-free allowance. AWS says Free account plans activate only Always Free offers, so verify whether API Gateway is available under the account's selected plan or uses credits.
- **Cognito:** The service is optional and disabled by default. Check current MAU and feature allowances, plus email-delivery behavior, for the target account and Region.
- **Hosting:** By default the stack can host the frontend on a private S3 bucket behind CloudFront (see below), which needs a verified AWS account. The live demo uses `-c enableWebHosting=false` and AWS Amplify Hosting instead (its free tier covers a small static site).

## codeconquest audit platform resources

These are added for the audit platform and are not covered by the starter's notes above:

- **Amazon Bedrock:** every analysed project makes model calls (one per batch of files, one to combine when there are several batches, and one for the AI Judge; invalid output is requested once more). Charges are per input and output token and depend on the model. Unchanged files reuse cached results. Use `-c analyzer=heuristic` for a demo with no model charges. See [Bedrock pricing](https://aws.amazon.com/bedrock/pricing/).
- **DynamoDB audit table:** on-demand (pay per request) because project items are several KB each. Check current on-demand pricing and whether credits apply to your plan.
- **S3:** stores uploads (up to 20 MB each), extracted text and cached results; all expire after `uploadRetentionDays` (default 30). Requests and storage are billed. See [S3 pricing](https://aws.amazon.com/s3/pricing/).
- **Step Functions (Standard workflows):** billed per state transition; each analysis is about 5 to 10 transitions including retries. See [Step Functions pricing](https://aws.amazon.com/step-functions/pricing/).
- **CloudFront and the web bucket:** one distribution on the cheapest price class (North America and Europe edges) serving a few hundred KB of static files from a private S3 bucket. Billing is per request and per GB transferred out; check the current free allowance for your account plan. See [CloudFront pricing](https://aws.amazon.com/cloudfront/pricing/). The web bucket and distribution are removed by `cdk destroy`.
- **EventBridge:** S3 events delivered to EventBridge, one per upload.
- **Lambda:** the pipeline function uses 1024 MB and can run for minutes while waiting for Bedrock, so it uses far more GB-seconds per project than the API function.
- **CloudWatch Logs:** both functions and the state machine log with one-week retention.

AWS's current offer pages: [Lambda and API Gateway](https://aws.amazon.com/free/serverless/), [DynamoDB](https://aws.amazon.com/free/database/), and [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/).

## Switching DynamoDB billing mode

The default `provisioned` mode starts at 1 RCU and 1 WCU. This is a deliberately small configuration, not a promise that every traffic pattern fits. Increase capacity only after observing demand and checking the account's combined free allowance.

To choose on-demand billing instead, pass `-c billingMode=on-demand`. On-demand can suit unpredictable workloads because it charges for requests rather than reserved throughput, but it can consume promotional credits or create charges after credits/free allowances are exhausted. Compare both modes in the AWS Pricing Calculator before production.

## Before and after deployment

Set Free Tier usage alerts and an AWS Budget where available. Keep CloudWatch log retention short, avoid verbose payload logging, and review data transfer and request counts. Remember that the DynamoDB table is retained on `cdk destroy`; delete it separately only after confirming that the data can be removed. CDK bootstrap resources also remain in the account until explicitly cleaned up.
