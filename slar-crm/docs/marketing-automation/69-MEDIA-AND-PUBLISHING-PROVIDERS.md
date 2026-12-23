# Media and publishing providers

## Pictures

| Check | Rule |
|---|---|
| Type | JPEG or PNG, decided by the bytes. The declared type must match |
| Size | At most 8 MB |
| Dimensions | At most 40 megapixels, PNG 16. Read from the header before anything is unpacked |
| Structure | The whole file must be complete. Damaged files and unknown forms are refused |
| Contents | Camera data, location, comments and text after the end are removed. The orientation is kept |
| Other formats, addresses, videos | Refused. The server never loads a picture from an address given by a user |

Pictures go to the existing private S3 bucket under marketing-media/ and the owner's name. The API reads only that folder, checks the owner, and sends the bytes itself, so customer documents cannot be reached and the storage address is not shown. Each upload is stored once.

| Platform | Picture rules | Text rules |
|---|---|---|
| Facebook | Optional | 5000 characters, a limit of this application |
| Instagram | Required, JPEG only, at least 320 pixels wide, ratio 4:5 to 1.91:1 | 2200 characters, 30 hashtags, 20 mentions |

Meta rescales pictures wider than 1440 pixels. The Instagram rules are from the [media reference](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media/). Problems are shown in the composer and preview and stop submission.

## Provider interface

SocialProvider has: authorizationUrl, authorize, publishFacebook, createContainer, containerState and publishContainer.

**MockSocialProvider** answers from memory and opens no connection. Its account names say synthetic and its numbers start with mock_. It can simulate success, a picture still being processed, an unclear answer, expired access, a missing permission, a refused account, a refused picture, a request limit, a temporary error and a refused post.

**MetaProvider** addresses only graph.facebook.com, v27.0, and refuses every call while one live condition is missing.

| Platform | Requests | Stored result |
|---|---|---|
| Facebook text | POST /{page}/feed with message | Returned post number |
| Facebook picture | POST /{page}/photos with url, caption and alt_text_custom | post_id |
| Instagram | POST /{ig}/media, GET status_code, POST /{ig}/media_publish | Returned media number |

Sources: [Page posts](https://developers.facebook.com/docs/pages-api/posts/), [Page photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/), [Instagram publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/).

Facebook addresses are built only from a returned number. Instagram returns no address, so none is shown. Meta loads the picture from a signed storage link that is valid for one hour.

The Instagram daily limit appears as both 100 and 50 posts in Meta's pages. Phase 10 must ask the publishing limit endpoint instead of relying on a number.

## Answers

| Meta codes | Stored reason |
|---|---|
| 190 | Access expired or withdrawn, account becomes Expired |
| 3, 10, 200 to 299 | Permission missing |
| 4, 17, 32, 613, 341, 80001, 80002 | Request limit |
| 1, 2 | Temporary. Unclear when it happens during publishing |
| 368, 506 | Refused, duplicate |

Provider text is never stored, logged or shown. Source: [error handling](https://developers.facebook.com/docs/graph-api/guides/error-handling/).
