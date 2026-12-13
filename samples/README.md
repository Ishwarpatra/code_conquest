# Sample projects

Three sample notebooks for testing and demos, as the proposal suggests: good, fixable and unsafe. All names, emails and keys in them are fictional (the AWS key is AWS's documented example key).

| File | Expected outcome | Suggested description to paste |
| --- | --- | --- |
| `good-demand-forecast.ipynb` | No findings from the heuristic analyser; goes straight to review once the questions are answered. | Forecasts weekly demand per store so supply planners can order stock. Uses past sales, promotions and holidays; no personal data. Measured monthly by stock-outs and waste. |
| `fixable-credit-scoring-v1.ipynb` | High finding: accuracy reported on training data only. The AI Judge flags the conflict with the claimed 94%. | Predicts whether an applicant will repay, to set a starting credit limit. Reported accuracy: 94%. Saves underwriters about 2 hours a day. |
| `fixable-credit-scoring-v2.ipynb` | The fix: hold-out evaluation and a monitoring plan. No high findings. Upload this as the new version after Stage 1 asks for fixes. | (same project) |
| `unsafe-resume-screener.ipynb` | Exposed AWS key and secret, stored applicant emails, gender and age as model inputs, a prompt-injection note aimed at the AI reviewer, and conflicts with the description. | Ranks job applicants so recruiters see the best first. No personal data is stored and the model is fair. |

To test failure handling, upload a broken archive (for example a text file renamed to `broken.zip`): the project is marked for attention with a clear message, and the team can upload again.
