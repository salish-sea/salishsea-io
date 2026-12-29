import { beforeAll, describe, expect, it } from 'vitest';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import {
  DEV_SITE_BUCKET_NAME, DOWNLOADS_BUCKET_NAME, InfraStack, MEDIA_BUCKET_NAME, STORE_REPLICA_BUCKET_NAME,
  cardRendererSource, edgeSecretFromContext, stubAllowedFromContext,
} from '../lib/infra-stack.ts';

const EDGE_SECRET = 'test-edge-secret-0123456789abcdef0123';

describe('stubAllowedFromContext', () => {
  it('accepts the string a CLI --context flag actually produces', () => {
    // `cdk synth --context allowStubCardRenderer=true` yields "true", not true.
    expect(stubAllowedFromContext('true')).toBe(true);
  });

  it('accepts the boolean a test App passes directly', () => {
    expect(stubAllowedFromContext(true)).toBe(true);
  });

  it.each([undefined, false, 'false', 'yes', '1', null, ''])('rejects %p', (value) => {
    expect(stubAllowedFromContext(value)).toBe(false);
  });
});

describe('cardRendererSource', () => {
  it('uses the built bundle when there is one', () => {
    expect(cardRendererSource(true, false)).toBe('bundle');
    expect(cardRendererSource(true, true)).toBe('bundle');
  });

  it('lets a test opt into the stub', () => {
    expect(cardRendererSource(false, true)).toBe('stub');
  });

  it('refuses to deploy a stub behind a live /cards/* behavior', () => {
    // `cdk deploy` from a clean checkout would otherwise ship a function that
    // 503s at every crawler, and the only symptom would be imageless previews.
    expect(() => cardRendererSource(false, false)).toThrow(/npm run build/);
  });
});

describe('edgeSecretFromContext', () => {
  it('passes a secret long enough to be one', () => {
    expect(edgeSecretFromContext(EDGE_SECRET)).toBe(EDGE_SECRET);
  });

  it.each([undefined, '', 'short', 42])('refuses %p: a deploy without it would key every feedback sender by its edge', (value) => {
    expect(() => edgeSecretFromContext(value)).toThrow(/edgeSecret/);
  });
});

describe('InfraStack', () => {
  let template: Template;
  const distFor = (alias: string) => (Object.values(template.findResources('AWS::CloudFront::Distribution'))
    .find((d: any) => d.Properties.DistributionConfig.Aliases?.includes(alias)) as any).Properties.DistributionConfig;
  const distConfig = () => distFor('salishsea.io');
  const behavior = (pattern: string) => distConfig().CacheBehaviors.find((b: any) => b.PathPattern === pattern);
  beforeAll(() => {
    // Tests synthesize without building the card-renderer bundle; a deploy may
    // not (see the guard in infra-stack.ts).
    const app = new cdk.App({ context: { allowStubCardRenderer: true, edgeSecret: EDGE_SECRET } });
    const stack = new InfraStack(app, 'TestStack', {
      env: { account: '648183724555', region: 'us-east-1' },
    });
    template = Template.fromStack(stack);
  });

  // The card renderer is the stack's only function; the edge function that answered
  // crawlers went in decision 129's step 4.
  it('creates the card renderer and no other function', () => {
    template.resourceCountIs('AWS::Lambda::Function', 1);
    template.resourceCountIs('AWS::Lambda::Version', 0);
  });

  it("creates salishsea.io's distribution and dev.salishsea.io's", () => {
    template.resourceCountIs('AWS::CloudFront::Distribution', 2);
  });

  // Decision 129: a crawler gets the page a person gets, so no behavior runs code at the edge.
  it('attaches no edge function to any behavior', () => {
    const config = distConfig();
    for (const behavior of [config.DefaultCacheBehavior, ...(config.CacheBehaviors ?? [])]) {
      expect(behavior.LambdaFunctionAssociations).toBeUndefined();
    }
  });

  // salish-xv35.16: salishsea.io reads the Fly app; only the nightly archive stays on S3.
  it('serves the site from the Fly app', () => {
    const config = distConfig();
    const origin = config.Origins.find((o: any) => o.Id === config.DefaultCacheBehavior.TargetOriginId);
    expect(origin.DomainName).toBe('salishsea-io.fly.dev');
    expect(origin.CustomOriginConfig.OriginProtocolPolicy).toBe('https-only');
  });

  it('has no /dwca/* behavior and no origin in the site bucket: the Fly app serves the archive under the default', () => {
    const config = distConfig();
    expect((config.CacheBehaviors ?? []).find((b: any) => b.PathPattern === '/dwca/*')).toBeUndefined();
    // the S3 origins are the photo bucket's (/media/*) and the downloads mirror's
    // (/downloads/*, decision 084), and nothing else
    const s3Origins = config.Origins.filter((o: any) => o.S3OriginConfig !== undefined);
    expect(s3Origins.map((o: any) => o.Id).sort())
      .toEqual([behavior('/downloads/*').TargetOriginId, behavior('/media/*').TargetOriginId].sort());
  });

  describe('the write API (decision 065)', () => {
    it('allows every method, caches nothing, and has no edge function', () => {
      const api = behavior('/api/*');
      expect(api.AllowedMethods).toEqual(expect.arrayContaining(['POST', 'PUT', 'DELETE']));
      // Managed-CachingDisabled
      expect(api.CachePolicyId).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
      expect(api.LambdaFunctionAssociations).toBeUndefined();
      expect(api.ViewerProtocolPolicy).toBe('https-only');
    });

    it('forwards the session cookie, the Origin the API checks, and the viewer address, but not Host', () => {
      template.hasResourceProperties('AWS::CloudFront::OriginRequestPolicy', {
        OriginRequestPolicyConfig: Match.objectLike({
          Name: 'salishsea-api',
          CookiesConfig: { CookieBehavior: 'all' },
          HeadersConfig: {
            HeaderBehavior: 'whitelist',
            // Content-Encoding says a post sent from Facebook is gzipped (decision 117).
            Headers: ['Origin', 'Content-Type', 'Content-Encoding', 'CloudFront-Viewer-Address'],
          },
        }),
      });
    });

    it('reaches the Fly app with the secret that marks a request as having come through CloudFront', () => {
      const config = distConfig();
      const origin = config.Origins.find((o: any) => o.Id === behavior('/api/*').TargetOriginId);
      expect(origin.DomainName).toBe('salishsea-io.fly.dev');
      expect(origin.OriginCustomHeaders).toEqual([{ HeaderName: 'x-origin-verify', HeaderValue: EDGE_SECRET }]);
      // and only there: the default behavior's requests do not carry it
      const site = config.Origins.find((o: any) => o.Id === config.DefaultCacheBehavior.TargetOriginId);
      expect(site.OriginCustomHeaders).toBeUndefined();
    });
  });

  describe("users' photos and the store's replica (decision 065)", () => {
    it('serves /media/* from the photo bucket through origin access control, GET and HEAD only', () => {
      const media = behavior('/media/*');
      expect(media.AllowedMethods).toEqual(['GET', 'HEAD']);
      expect(media.LambdaFunctionAssociations).toBeUndefined();
      template.hasResourceProperties('AWS::CloudFront::OriginAccessControl', {
        OriginAccessControlConfig: Match.objectLike({ OriginAccessControlOriginType: 's3' }),
      });
    });

    it.each([MEDIA_BUCKET_NAME, STORE_REPLICA_BUCKET_NAME])('keeps %s private, versioned, and past a teardown', (name) => {
      const [id, bucket] = Object.entries(template.findResources('AWS::S3::Bucket'))
        .find(([, b]: [string, any]) => b.Properties.BucketName === name) as [string, any];
      expect(bucket.DeletionPolicy).toBe('Retain');
      expect(bucket.Properties.VersioningConfiguration).toEqual({ Status: 'Enabled' });
      expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
        BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
      });
      expect(id).toBeDefined();
    });

    it("lets the Fly machine add photos and keep the replica, and nothing else", () => {
      const policies = Object.values(template.findResources('AWS::IAM::Policy'))
        .filter((p: any) => JSON.stringify(p.Properties.Users ?? []).includes('StoreWriter'));
      expect(policies).toHaveLength(1);
      const statements = (policies[0] as any).Properties.PolicyDocument.Statement;
      const actions = statements.flatMap((s: any) => [s.Action].flat()).sort();
      expect(actions).toEqual(['s3:DeleteObject', 's3:GetObject', 's3:ListBucket', 's3:PutObject', 's3:PutObject']);
      // no wildcard resource, and no delete on photos
      expect(JSON.stringify(statements)).not.toMatch(/"Resource":"\*"/);
      const addPhotos = statements.find((s: any) => s.Sid === 'AddPhotos');
      expect(addPhotos.Action).toBe('s3:PutObject');
    });

    it('creates no access key: the secret is made by hand and never passes through CloudFormation', () => {
      template.resourceCountIs('AWS::IAM::AccessKey', 0);
    });
  });

  describe("the image build's downloads mirror (decision 084)", () => {
    it('serves /downloads/* from its bucket through origin access control, GET and HEAD only, with no edge function', () => {
      const downloads = behavior('/downloads/*');
      expect(downloads.AllowedMethods).toEqual(['GET', 'HEAD']);
      expect(downloads.LambdaFunctionAssociations).toBeUndefined();
      expect(downloads.TargetOriginId).not.toBe(behavior('/media/*').TargetOriginId);
    });

    it('keeps the bucket private and past a teardown, and unversioned: a key is its content', () => {
      const [id, bucket] = Object.entries(template.findResources('AWS::S3::Bucket'))
        .find(([, b]: [string, any]) => b.Properties.BucketName === DOWNLOADS_BUCKET_NAME) as [string, any];
      expect(id).toBeDefined();
      expect(bucket.DeletionPolicy).toBe('Retain');
      expect(bucket.Properties.VersioningConfiguration).toBeUndefined();
      expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
        BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
      });
    });

    it('nothing but CloudFront may read it: no user or role policy names the bucket', () => {
      const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
      expect(policies).not.toContain('DownloadsBucket');
    });
  });

  describe('security headers (salish-isn)', () => {
    it('sends HSTS for a year on this host only, refuses framing, and forbids MIME sniffing', () => {
      template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
        ResponseHeadersPolicyConfig: Match.objectLike({
          Name: 'salishsea-security',
          SecurityHeadersConfig: Match.objectLike({
            StrictTransportSecurity: {
              AccessControlMaxAgeSec: 31536000, IncludeSubdomains: false, Preload: false, Override: true,
            },
            FrameOptions: { FrameOption: 'DENY', Override: true },
            ContentSecurityPolicy: { ContentSecurityPolicy: "frame-ancestors 'none'", Override: true },
            ContentTypeOptions: { Override: true },
          }),
        }),
      });
    });

    it('is on every behavior, whichever origin answers', () => {
      const behaviors = [distConfig().DefaultCacheBehavior, ...distConfig().CacheBehaviors];
      expect(behaviors.length).toBeGreaterThanOrEqual(5);
      const ids = new Set(behaviors.map((b: any) => JSON.stringify(b.ResponseHeadersPolicyId)));
      expect(ids.size).toBe(1);
      expect([...ids][0]).toContain('SecurityHeaders');
    });
  });

  // Decision 129, step 2: a map link's query reaches the preview handler on the Fly machine.
  describe("the map page's behavior (decision 129)", () => {
    const MANAGED_CACHING_OPTIMIZED = '658327ea-f89d-4fab-a63d-7e88639e58f6';
    const mapPage = () => behavior('/index.html');

    it('exists, with the path pattern that CloudFront matches after applying the default root object', () => {
      expect(mapPage()).toBeDefined();
      expect(distConfig().CacheBehaviors.filter((b: any) => b.PathPattern === '/').length).toBe(0);
    });

    it('is the default behavior in everything but its cache policy', () => {
      const { CachePolicyId: _a, PathPattern: _b, ...twin } = mapPage();
      const { CachePolicyId: defaultPolicy, ...defaults } = distConfig().DefaultCacheBehavior;
      expect(defaultPolicy).toBe(MANAGED_CACHING_OPTIMIZED);
      expect(twin).toEqual(defaults);
      // spelled out, so that a change to both at once still has to be meant
      expect(twin.Compress).toBe(true);
      expect(twin.ViewerProtocolPolicy).toBe('redirect-to-https');
      expect(JSON.stringify(twin.ResponseHeadersPolicyId)).toContain('SecurityHeaders');
    });

    it('keys its cache on o, d, x, y and z and on nothing else but the encoding', () => {
      const policies = template.findResources('AWS::CloudFront::CachePolicy');
      const mine = Object.entries(policies).find(([id]) => JSON.stringify(mapPage().CachePolicyId).includes(id)) as [string, any];
      const config = mine[1].Properties.CachePolicyConfig;
      const key = config.ParametersInCacheKeyAndForwardedToOrigin;
      expect(key.QueryStringsConfig).toEqual({ QueryStringBehavior: 'whitelist', QueryStrings: ['o', 'd', 'x', 'y', 'z'] });
      expect(key.HeadersConfig).toEqual({ HeaderBehavior: 'none' });
      expect(key.CookiesConfig).toEqual({ CookieBehavior: 'none' });
      expect(key.EnableAcceptEncodingBrotli).toBe(true);
      expect(key.EnableAcceptEncodingGzip).toBe(true);
    });

    it("has the managed CachingOptimized policy's lifetimes", () => {
      // https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html
      template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
        CachePolicyConfig: Match.objectLike({ Name: 'salishsea-map-page', MinTTL: 1, DefaultTTL: 86400, MaxTTL: 31536000 }),
      });
    });

    it('is the only behavior that keys on a query string, and no other behavior is on this policy', () => {
      const others = [distConfig().DefaultCacheBehavior, ...distConfig().CacheBehaviors.filter((b: any) => b.PathPattern !== '/index.html')];
      expect(others.some((b: any) => JSON.stringify(b.CachePolicyId) === JSON.stringify(mapPage().CachePolicyId))).toBe(false);
    });

    it("is not on the dev distribution, whose app comes from a bucket and has no handler", () => {
      expect(distFor('dev.salishsea.io').CacheBehaviors.find((b: any) => b.PathPattern === '/index.html')).toBeUndefined();
    });
  });

  describe('dev.salishsea.io (decision 072)', () => {
    const dev = () => distFor('dev.salishsea.io');
    const devBehavior = (pattern: string) => dev().CacheBehaviors.find((b: any) => b.PathPattern === pattern);
    const originOf = (b: any) => dev().Origins.find((o: any) => o.Id === b.TargetOriginId);

    it('serves the app from its own private bucket', () => {
      const origin = originOf(dev().DefaultCacheBehavior);
      expect(origin.S3OriginConfig).toBeDefined();
      const [, bucket] = Object.entries(template.findResources('AWS::S3::Bucket'))
        .find(([, b]: [string, any]) => b.Properties.BucketName === DEV_SITE_BUCKET_NAME) as [string, any];
      expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
        BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
      });
    });

    it.each(['/read-path/*', '/status/*', '/dwca/*', '/api/*'])('passes %s through to the Fly app', (pattern) => {
      expect(originOf(devBehavior(pattern)).DomainName).toBe('salishsea-io.fly.dev');
    });

    it('cannot write: /api/* is GET and HEAD, with no cookies and no CloudFront secret', () => {
      const api = devBehavior('/api/*');
      expect(api.AllowedMethods).toEqual(['GET', 'HEAD']);
      expect(api.OriginRequestPolicyId).toBeUndefined();
      // Managed-CachingDisabled: no session to leak, but no stale "nobody" either
      expect(api.CachePolicyId).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
      for (const origin of dev().Origins) expect(origin.OriginCustomHeaders).toBeUndefined();
    });

    it('has no edge function, so a crawler gets no preview from the copy', () => {
      expect(dev().DefaultCacheBehavior.LambdaFunctionAssociations).toBeUndefined();
    });

    it('asks search engines not to index the copy', () => {
      template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
        ResponseHeadersPolicyConfig: Match.objectLike({
          CustomHeadersConfig: { Items: [Match.objectLike({ Header: 'X-Robots-Tag', Override: true })] },
        }),
      });
      for (const b of [dev().DefaultCacheBehavior, ...dev().CacheBehaviors]) {
        expect(b.ResponseHeadersPolicyId).toBeDefined();
      }
    });

    it('names itself in DNS', () => {
      for (const type of ['A', 'AAAA']) {
        template.hasResourceProperties('AWS::Route53::RecordSet', {
          Name: 'dev.salishsea.io.', Type: type, HostedZoneId: 'Z0267557TOKCHC5IUMVH',
        });
      }
    });
  });

  describe('card renderer', () => {
    it('serves /cards/* from its own behavior', () => {
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: {
          CacheBehaviors: Match.arrayWith([
            Match.objectLike({ PathPattern: '/cards/*' }),
          ]),
        },
      });
    });

    it('reaches the renderer only through CloudFront, via IAM auth + OAC', () => {
      template.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'AWS_IAM' });
      // There is also an OAC for the S3 origin; this asserts the Lambda one.
      template.hasResourceProperties('AWS::CloudFront::OriginAccessControl', {
        OriginAccessControlConfig: Match.objectLike({
          OriginAccessControlOriginType: 'lambda',
          SigningBehavior: 'always',
        }),
      });
    });

    it('caps how long a card can be cached, whatever the origin asks for', () => {
      // A year-long cache over cards that turned out to be broken is what made
      // the fontless deploy need a manual invalidation to undo.
      template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
        CachePolicyConfig: Match.objectLike({
          Name: 'salishsea-cards',
          MaxTTL: 30 * 24 * 3600,
          // Applies only if the renderer sends no Cache-Control at all.
          DefaultTTL: 300,
          MinTTL: 0,
        }),
      });
    });

    it('caches cards on the path alone', () => {
      template.hasResourceProperties('AWS::CloudFront::CachePolicy', {
        CachePolicyConfig: Match.objectLike({
          Name: 'salishsea-cards',
          ParametersInCacheKeyAndForwardedToOrigin: Match.objectLike({
            QueryStringsConfig: { QueryStringBehavior: 'none' },
            CookiesConfig: { CookieBehavior: 'none' },
            HeadersConfig: { HeaderBehavior: 'none' },
          }),
        }),
      });
    });

    it('points fontconfig at the bundled fonts', () => {
      // The Lambda image has no fonts. Without this, librsvg draws every glyph
      // as a .notdef box and still returns a valid JPEG of plausible size — so
      // status, content-type and byte-count checks all pass while the card is
      // unreadable. That reached production on 2026-07-27.
      template.hasResourceProperties('AWS::Lambda::Function', {
        Handler: 'handler.handler',
        Environment: { Variables: Match.objectLike({ FONTCONFIG_PATH: '/var/task/fonts' }) },
      });
    });

  });
});
