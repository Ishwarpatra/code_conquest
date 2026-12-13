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
- **Hosting:** This stack does not create S3 or CloudFront resources. Static site hosting is intentionally left to the parallel frontend project and must be costed separately.

AWS's current offer pages: [Lambda and API Gateway](https://aws.amazon.com/free/serverless/), [DynamoDB](https://aws.amazon.com/free/database/), and [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/).

## Switching DynamoDB billing mode

The default `provisioned` mode starts at 1 RCU and 1 WCU. This is a deliberately small configuration, not a promise that every traffic pattern fits. Increase capacity only after observing demand and checking the account's combined free allowance.

To choose on-demand billing instead, pass `-c billingMode=on-demand`. On-demand can suit unpredictable workloads because it charges for requests rather than reserved throughput, but it can consume promotional credits or create charges after credits/free allowances are exhausted. Compare both modes in the AWS Pricing Calculator before production.

## Before and after deployment

Set Free Tier usage alerts and an AWS Budget where available. Keep CloudWatch log retention short, avoid verbose payload logging, and review data transfer and request counts. Remember that the DynamoDB table is retained on `cdk destroy`; delete it separately only after confirming that the data can be removed. CDK bootstrap resources also remain in the account until explicitly cleaned up.
