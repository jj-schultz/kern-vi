#import <Cocoa/Cocoa.h>
int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if(argc!=4)return 2;
        NSString *root=@(argv[2]);
        NSURL *app=[NSURL fileURLWithPath:@(argv[1])];
        NSURL *file=[NSURL fileURLWithPath:[root stringByAppendingPathComponent:@(argv[3])]];
        if(![app.path hasPrefix:root] || ![root.lastPathComponent hasPrefix:@"kern-flow-"])return 2;
        NSWorkspaceOpenConfiguration *config=[NSWorkspaceOpenConfiguration configuration];
        config.environment=@{@"KERN_FLOW":@"os",@"KERN_FIXTURE":root};
        __block BOOL done=NO;
        __block int result=1;
        [NSWorkspace.sharedWorkspace openURLs:@[file] withApplicationAtURL:app
             configuration:config completionHandler:^(NSRunningApplication *opened,NSError *err){
            if(opened)printf("Opened PID %d\n",opened.processIdentifier);
            if(err)NSLog(@"%@",err);
            if(opened&&[opened.bundleIdentifier isEqualToString:@"app.kern.flow-fixture"])result=0;
            done=YES;
        }];
        NSDate *until=[NSDate dateWithTimeIntervalSinceNow:8];
        while(!done&&until.timeIntervalSinceNow>0)
            [NSRunLoop.currentRunLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
        return result;
    }
}
